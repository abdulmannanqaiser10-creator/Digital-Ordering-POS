/**
 * Safe bootstrap: push is separate. This only creates baseline Lexcore data
 * when the database has zero restaurants — never deletes existing records.
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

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
