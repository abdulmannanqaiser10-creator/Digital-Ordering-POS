import { parseJsonObject } from "@/lib/utils";
import {
  resolveRestaurantBySlug,
  resolveRestaurantForLexRoute,
  serializeMenuCategories,
  type MenuRestaurant,
} from "@/lib/restaurant-resolve";
import { prisma } from "@/lib/prisma";
import type { OrderItem } from "@prisma/client";

export async function loadTableMenuPageData(slug: string, tableNumber: number) {
  const restaurant = await resolveRestaurantBySlug(slug, tableNumber);
  if (!restaurant || restaurant.tables.length === 0) return null;
  return buildTableMenuPayload(restaurant, tableNumber);
}

export async function loadLexTableMenuPageData(tableNumber: number) {
  const restaurant = await resolveRestaurantForLexRoute(tableNumber);
  if (!restaurant || restaurant.tables.length === 0) return null;
  return buildTableMenuPayload(restaurant, tableNumber);
}

async function buildTableMenuPayload(restaurant: MenuRestaurant, tableNumber: number) {
  const activeOrder = await prisma.order.findFirst({
    where: {
      restaurantId: restaurant.id,
      table: { tableNumber, active: true },
      status: { in: ["NEW", "ACCEPTED"] },
    },
    include: { items: true },
    orderBy: { createdAt: "desc" },
  });

  const serializedActiveOrder = activeOrder
    ? {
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
      }
    : null;

  return {
    restaurant: {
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
    },
    categories: serializeMenuCategories(restaurant.categories),
    tableNumber,
    activeOrder: serializedActiveOrder,
    restaurantId: restaurant.id,
    restaurantSlug: restaurant.slug,
  };
}