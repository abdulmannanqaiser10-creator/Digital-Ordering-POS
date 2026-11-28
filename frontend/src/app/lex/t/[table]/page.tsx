import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { connection } from "next/server";
import { CustomerMenu } from "@/components/CustomerMenu";
import {
  loadActiveOrder,
  loadRestaurantForMenu,
  loadRestaurantMeta,
  serializeCustomerRestaurant,
  serializeMenuCategories,
} from "@/lib/restaurant-menu";

type Props = {
  params: Promise<{ table: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const restaurant = await loadRestaurantMeta(null);
  return {
    title: "Menu",
    description: restaurant?.description ?? "Café Foodizo digital menu",
  };
}

/**
 * Public short URL: /lex/t/1
 * Loads Café Foodizo (foodizo → 4am → findFirst) and the requested table.
 */
export default async function LexTableMenuPage({ params }: Props) {
  await connection();

  const { table } = await params;
  const tableNumber = Number(table);

  if (!Number.isInteger(tableNumber) || tableNumber < 1) {
    notFound();
  }

  const restaurant = await loadRestaurantForMenu(null, tableNumber);

  if (!restaurant || restaurant.tables.length === 0) {
    notFound();
  }

  const serializedActiveOrder = await loadActiveOrder(restaurant.id, tableNumber);

  return (
    <Suspense>
      <CustomerMenu
        restaurant={serializeCustomerRestaurant(restaurant)}
        categories={serializeMenuCategories(restaurant.categories)}
        tableNumber={tableNumber}
        activeOrder={serializedActiveOrder}
      />
    </Suspense>
  );
}
