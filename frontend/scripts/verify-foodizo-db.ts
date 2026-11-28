import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const restaurants = await prisma.restaurant.findMany({
    select: {
      slug: true,
      name: true,
      _count: { select: { orders: true, tables: true, users: true } },
    },
  });
  console.log("restaurants:", JSON.stringify(restaurants, null, 2));

  const table1 = await prisma.table.findFirst({
    where: { tableNumber: 1, active: true },
    include: { restaurant: { select: { slug: true, name: true } } },
    orderBy: { createdAt: "asc" },
  });
  console.log("active table 1:", table1?.restaurant?.slug, table1?.restaurant?.name, table1?.id);

  const admin = await prisma.user.findFirst({
    where: { role: "ADMIN", restaurant: { slug: "foodizo" } },
    include: { restaurant: { select: { slug: true } } },
  });
  console.log("foodizo admin:", admin?.email, admin?.restaurant.slug);

  const recent = await prisma.order.findMany({
    where: { restaurant: { slug: "foodizo" } },
    orderBy: { createdAt: "desc" },
    take: 3,
    select: { orderNumber: true, status: true, total: true, createdAt: true, customerName: true },
  });
  console.log("recent foodizo orders:", JSON.stringify(recent, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
