/**
 * Safe bootstrap: push is separate. This only creates baseline Lexcore data
 * when the database has zero restaurants — never deletes existing records.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

/** Additive DDL so builds do not fail when PrivateRoom is not migrated yet. */
async function ensureReservationRoomSchema(client: PrismaClient) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS "PrivateRoom" (
      "id" TEXT NOT NULL,
      "restaurantId" TEXT NOT NULL,
      "name" TEXT NOT NULL,
      "price" DOUBLE PRECISION NOT NULL,
      "sortOrder" INTEGER NOT NULL DEFAULT 0,
      "active" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "PrivateRoom_pkey" PRIMARY KEY ("id")
    )`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "PrivateRoom_restaurantId_name_key" ON "PrivateRoom"("restaurantId", "name")`,
    `CREATE INDEX IF NOT EXISTS "PrivateRoom_restaurantId_sortOrder_idx" ON "PrivateRoom"("restaurantId", "sortOrder")`,
    `ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "orderNumber" TEXT`,
    `ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "foodTotal" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "roomId" TEXT`,
    `ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "roomName" TEXT`,
    `ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "roomPrice" DOUBLE PRECISION NOT NULL DEFAULT 0`,
    `ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "guestCount" INTEGER`,
    `ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "notes" TEXT`,
    `ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "paymentHistory" TEXT`,
    `ALTER TABLE "Reservation" ADD COLUMN IF NOT EXISTS "movedToOrdersAt" TIMESTAMP(3)`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Reservation_restaurantId_orderNumber_key" ON "Reservation"("restaurantId", "orderNumber")`,
    `CREATE INDEX IF NOT EXISTS "Reservation_restaurantId_roomId_reservedAt_idx" ON "Reservation"("restaurantId", "roomId", "reservedAt")`,
    `CREATE INDEX IF NOT EXISTS "Reservation_restaurantId_movedToOrdersAt_idx" ON "Reservation"("restaurantId", "movedToOrdersAt")`,
    `ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "reservationId" TEXT`,
    `CREATE INDEX IF NOT EXISTS "Payment_reservationId_idx" ON "Payment"("reservationId")`,
    `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "reservationId" TEXT`,
    `CREATE UNIQUE INDEX IF NOT EXISTS "Order_reservationId_key" ON "Order"("reservationId")`,
  ];

  for (const sql of statements) {
    try {
      await client.$executeRawUnsafe(sql);
    } catch (e) {
      console.warn("Schema ensure statement skipped:", e instanceof Error ? e.message : e);
    }
  }

  try {
    await client.$executeRawUnsafe(`
      DO $$ BEGIN
        ALTER TABLE "PrivateRoom"
          ADD CONSTRAINT "PrivateRoom_restaurantId_fkey"
          FOREIGN KEY ("restaurantId") REFERENCES "Restaurant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
  } catch {
    /* ignore */
  }

  try {
    await client.$executeRawUnsafe(`
      DO $$ BEGIN
        ALTER TABLE "Reservation"
          ADD CONSTRAINT "Reservation_roomId_fkey"
          FOREIGN KEY ("roomId") REFERENCES "PrivateRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE;
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
  } catch {
    /* ignore */
  }
}

async function main() {
  const count = await prisma.restaurant.count();
  if (count > 0) {
    const first = await prisma.restaurant.findFirst({ orderBy: { createdAt: "asc" } });
    console.log(`Bootstrap skip — ${count} restaurant(s) exist. First: ${first?.slug} / ${first?.name}`);

    // Keep a single shared tenant with Foodizo POS (slug must be `foodizo`).
    if (first && first.slug === "lex") {
      const foodizoExists = await prisma.restaurant.findUnique({ where: { slug: "foodizo" } });
      if (!foodizoExists) {
        await prisma.restaurant.update({
          where: { id: first.id },
          data: {
            slug: "foodizo",
            name: first.name === "Lexcore Solutions" ? "Cafe Foodizo" : first.name,
          },
        });
        console.log("Aligned shared restaurant slug to foodizo for Foodizo POS sync");
      }
    }

    // Do not rename Foodizo. Only touch legacy 4AM rows.
    if (first && first.slug !== "foodizo" && (first.slug === "4am" || first.name.includes("4AM"))) {
      await prisma.restaurant.update({
        where: { id: first.id },
        data: {
          slug: first.slug === "4am" ? "foodizo" : first.slug,
          name: first.name.includes("4AM") ? "Cafe Foodizo" : first.name,
        },
      });
      console.log("Updated legacy 4AM branding on existing restaurant");
    }

    try {
      await ensureReservationRoomSchema(prisma);
      const restaurants = await prisma.restaurant.findMany({ select: { id: true } });
      const defaultRooms = [
        { name: "Room 1", price: 10000, sortOrder: 1 },
        { name: "Room 2", price: 15000, sortOrder: 2 },
        { name: "Room 3", price: 20000, sortOrder: 3 },
      ];
      for (const r of restaurants) {
        const roomCount = await prisma.privateRoom.count({ where: { restaurantId: r.id } });
        if (roomCount === 0) {
          await prisma.privateRoom.createMany({
            data: defaultRooms.map((room) => ({ ...room, restaurantId: r.id, active: true })),
          });
          console.log(`Created default private rooms for restaurant ${r.id}`);
        }
      }
    } catch (roomErr) {
      console.warn("Skipping private-room bootstrap (schema may not be ready yet):", roomErr);
    }

    if (first) {
      const tableOne = await prisma.table.findFirst({
        where: { restaurantId: first.id, tableNumber: 1 },
      });
      if (!tableOne) {
        await prisma.table.create({
          data: {
            restaurantId: first.id,
            tableNumber: 1,
            uniqueCode: `lex-t1-${Date.now().toString(36)}`,
            active: true,
          },
        });
        console.log("Created table 1");
      } else if (!tableOne.active) {
        await prisma.table.update({ where: { id: tableOne.id }, data: { active: true } });
        console.log("Activated table 1");
      }
    }
    return;
  }

  console.log("Empty database — creating Lexcore Solutions baseline…");
  const passwordHash = await bcrypt.hash("password123", 10);

  const restaurant = await prisma.restaurant.create({
    data: {
      name: "Lexcore Solutions",
      slug: "lex",
      description: "Premium restaurant POS by Lexcore Solutions.",
      phone: "+92 300 0000000",
      address: "Lexcore Solutions",
    },
  });

  await prisma.user.create({
    data: {
      email: "admin@lexcore.solutions",
      passwordHash,
      name: "Admin",
      role: "ADMIN",
      restaurantId: restaurant.id,
    },
  });

  for (let n = 1; n <= 12; n++) {
    await prisma.table.create({
      data: {
        restaurantId: restaurant.id,
        tableNumber: n,
        uniqueCode: `lex-t${n}-${Math.random().toString(36).slice(2, 8)}`,
        active: true,
      },
    });
  }

  const starters = await prisma.menuCategory.create({
    data: { restaurantId: restaurant.id, name: "Starters", sortOrder: 1 },
  });
  const mains = await prisma.menuCategory.create({
    data: { restaurantId: restaurant.id, name: "Mains", sortOrder: 2 },
  });
  const drinks = await prisma.menuCategory.create({
    data: { restaurantId: restaurant.id, name: "Drinks", sortOrder: 3 },
  });

  await prisma.menuItem.createMany({
    data: [
      {
        restaurantId: restaurant.id,
        categoryId: starters.id,
        name: "Garlic Bread",
        description: "Toasted ciabatta with garlic butter",
        price: 450,
        available: true,
      },
      {
        restaurantId: restaurant.id,
        categoryId: mains.id,
        name: "Grilled Chicken",
        description: "Herb-marinated chicken with sides",
        price: 1450,
        available: true,
        popular: true,
      },
      {
        restaurantId: restaurant.id,
        categoryId: drinks.id,
        name: "Fresh Lemonade",
        description: "House-pressed lemonade",
        price: 350,
        available: true,
      },
    ],
  });

  console.log("Bootstrap complete: slug=lex, tables=1–12, sample menu items");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
