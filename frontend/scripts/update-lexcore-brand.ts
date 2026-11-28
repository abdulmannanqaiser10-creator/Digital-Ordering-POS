import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const restaurant = await prisma.restaurant.findFirst({ orderBy: { createdAt: "asc" } });
  if (!restaurant) {
    console.log("No restaurant found");
    return;
  }

  console.log("Current restaurant:", restaurant.id, restaurant.slug, restaurant.name);

  const nextSlug =
    restaurant.slug === "4am" || restaurant.slug === "4AM" || !restaurant.slug
      ? "lex"
      : restaurant.slug;

  const nextName =
    restaurant.name === "4AM" ||
    restaurant.name === "4am Coffee" ||
    restaurant.name === "4AM Coffee & More" ||
    restaurant.name.includes("4AM")
      ? "Lexcore Solutions"
      : restaurant.name;

  const updated = await prisma.restaurant.update({
    where: { id: restaurant.id },
    data: { slug: nextSlug, name: nextName },
  });

  console.log("Updated restaurant:", updated.slug, updated.name);

  const tables = await prisma.table.findMany({
    where: { restaurantId: updated.id },
    orderBy: { tableNumber: "asc" },
    take: 8,
  });
  console.log(
    "Tables:",
    tables.map((t) => ({ n: t.tableNumber, active: t.active }))
  );

  // Ensure table 1 exists and is active for /lex/t/1
  const tableOne = tables.find((t) => t.tableNumber === 1);
  if (!tableOne) {
    await prisma.table.create({
      data: {
        restaurantId: updated.id,
        tableNumber: 1,
        uniqueCode: `lex-t1-${Date.now().toString(36)}`,
        active: true,
      },
    });
    console.log("Created active table 1");
  } else if (!tableOne.active) {
    await prisma.table.update({ where: { id: tableOne.id }, data: { active: true } });
    console.log("Activated table 1");
  }

  const users = await prisma.user.count({ where: { restaurantId: updated.id } });
  console.log("Users:", users);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
