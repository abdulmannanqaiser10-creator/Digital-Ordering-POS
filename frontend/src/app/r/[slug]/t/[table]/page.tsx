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
  params: Promise<{ slug: string; table: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  await connection();
  const restaurant = await loadRestaurantMeta(slug);
  return {
    title: "Menu",
    description: restaurant?.description ?? "Digital restaurant menu",
  };
}

export default async function TableMenuPage({ params }: Props) {
  // Always read latest menu from the shared DB (CRM writes here too).
  await connection();

  const { slug, table } = await params;
  const tableNumber = Number(table);

  if (!Number.isInteger(tableNumber) || tableNumber < 1) {
    notFound();
  }

  const restaurant = await loadRestaurantForMenu(slug, tableNumber);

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
