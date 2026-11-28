import type { MenuCategory, MenuItem, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const MENU_INCLUDE = {
  categories: {
    orderBy: { sortOrder: "asc" as const },
    include: {
      items: {
        where: { available: true },
        orderBy: { name: "asc" as const },
      },
    },
  },
} satisfies Prisma.RestaurantInclude;

export function isLegacyMenuSlug(slug: string) {
  return slug === "4am" || slug === "lex" || slug === "foodizo";
}

export async function resolveRestaurantBySlug(
  slug: string,
  tableNumber: number
) {
  const withTables = {
    ...MENU_INCLUDE,
    tables: {
      where: { tableNumber, active: true },
    },
  } satisfies Prisma.RestaurantInclude;

  let restaurant = await prisma.restaurant.findUnique({
    where: { slug },
    include: withTables,
  });

  if (!restaurant && isLegacyMenuSlug(slug)) {
    restaurant =
      (await prisma.restaurant.findUnique({ where: { slug: "foodizo" }, include: withTables })) ??
      (await prisma.restaurant.findUnique({ where: { slug: "lex" }, include: withTables })) ??
      (await prisma.restaurant.findUnique({ where: { slug: "4am" }, include: withTables })) ??
      (await prisma.restaurant.findFirst({ include: withTables }));
  }

  return restaurant;
}

/** Digital menu URL `/lex/t/[table]` — prefer Foodizo shared tenant, then legacy fallbacks. */
export async function resolveRestaurantForLexRoute(tableNumber: number) {
  const withTables = {
    ...MENU_INCLUDE,
    tables: {
      where: { tableNumber, active: true },
    },
  } satisfies Prisma.RestaurantInclude;

  return (
    (await prisma.restaurant.findUnique({ where: { slug: "foodizo" }, include: withTables })) ??
    (await prisma.restaurant.findUnique({ where: { slug: "lex" }, include: withTables })) ??
    (await prisma.restaurant.findFirst({ include: withTables })) ??
    (await prisma.restaurant.findUnique({ where: { slug: "4am" }, include: withTables }))
  );
}

export type MenuRestaurant = NonNullable<Awaited<ReturnType<typeof resolveRestaurantBySlug>>>;

export function serializeMenuCategories(
  categories: (MenuCategory & { items: MenuItem[] })[]
) {
  return categories
    .filter((c) => c.items.length > 0)
    .map((c) => ({
      id: c.id,
      name: c.name,
      items: c.items.map((i) => ({
        id: i.id,
        name: i.name,
        description: i.description,
        price: i.price,
        imageUrl: i.imageUrl,
        available: i.available,
        categoryId: i.categoryId,
        featured: i.featured,
        popular: i.popular,
        todaySpecial: i.todaySpecial,
        options: i.options,
      })),
    }));
}