import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();
try {
  const restaurants = await p.restaurant.findMany({
    select: {
      id: true,
      name: true,
      slug: true,
      _count: { select: { tables: true, users: true, menuItems: true } },
    },
  });
  const users = await p.user.findMany({
    select: { email: true, name: true, role: true },
  });
  const tables = await p.table.findMany({
    take: 8,
    orderBy: { tableNumber: "asc" },
    select: { tableNumber: true, active: true, code: true, restaurantId: true },
  });
  console.log(JSON.stringify({ restaurants, users, tables }, null, 2));
} finally {
  await p.$disconnect();
}
