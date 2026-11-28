import type { MenuCategory, MenuItem, OrderItem, Restaurant, Table } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseJsonObject } from "@/lib/utils";

export const LEGACY_MENU_SLUGS = new Set(["4am", "foodizo", "lex"]);

export type RestaurantWithMenu = Restaurant & {
  categories: (MenuCategory & { items: MenuItem[] })[];
  tables: Table[];
};

function menuInclude(tableNumber: number) {
  return {
    categories: {
      orderBy: { sortOrder: "asc" as const },
      include: {
        items: {
          where: { available: true },
          orderBy: { name: "asc" as const },
        },
      },
    },
    tables: {
      where: { tableNumber, active: true },
    },
  };
}

/** Resolve by exact slug, or for legacy aliases fall back to foodizo → 4am → findFirst. */
export async function loadRestaurantForMenu(
  slug: string | null,
  tableNumber: number
): Promise<RestaurantWithMenu | null> {
  const include = menuInclude(tableNumber);

  if (slug) {
    const bySlug = await prisma.restaurant.findUnique({
      where: { slug },
      include,
    });
    if (bySlug) return bySlug;
    if (!LEGACY_MENU_SLUGS.has(slug)) return null;
  }

  for (const candidate of ["foodizo", "4am"] as const) {
    const found = await prisma.restaurant.findUnique({
      where: { slug: candidate },
      include,
    });
    if (found) return found;
  }

  return prisma.restaurant.findFirst({ include });
}

export async function loadRestaurantMeta(slug: string | null) {
  if (slug) {
    const bySlug = await prisma.restaurant.findUnique({ where: { slug } });
    if (bySlug) return bySlug;
    if (!LEGACY_MENU_SLUGS.has(slug)) return null;
  }

  for (const candidate of ["foodizo", "4am"] as const) {
    const found = await prisma.restaurant.findUnique({ where: { slug: candidate } });
    if (found) return found;
  }

  return prisma.restaurant.findFirst();
}

export function serializeCustomerRestaurant(restaurant: Restaurant) {
  return {
    name: restaurant.name,
    slug: restaurant.slug,
    logo: restaurant.logo,
    coverImage: restaurant.coverImage,
    description: restaurant.description,
    phone: restaurant.phone,
    whatsapp: restaurant.whatsapp,
    address: restaurant.address,
    googleMapsUrl: restaurant.googleMapsUrl,
    openingHours: parseJsonObject(restaurant.openingHours),
    socialLinks: parseJsonObject(restaurant.socialLinks),
  };
}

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

export async function loadActiveOrder(restaurantId: string, tableNumber: number) {
  const activeOrder = await prisma.order.findFirst({
    where: {
      restaurantId,
      table: { tableNumber, active: true },
      status: { in: ["NEW", "ACCEPTED"] },
    },
    include: {
      items: true,
    },
    orderBy: { createdAt: "desc" },
  });

  if (!activeOrder) return null;

  return {
    id: activeOrder.id,
    orderNumber: activeOrder.orderNumber,
    status: activeOrder.status,
    total: activeOrder.total,
    createdAt: activeOrder.createdAt.toISOString(),
    items: activeOrder.items.map((item: OrderItem) => ({
      id: item.id,
      menuItemId: item.menuItemId,
      itemName: item.itemName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
    })),
  };
}
