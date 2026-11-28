import { Suspense } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { connection } from "next/server";
import { CustomerMenu } from "@/components/CustomerMenu";
import { loadLexTableMenuPageData } from "@/lib/table-menu-props";
import { resolveRestaurantForLexRoute } from "@/lib/restaurant-resolve";

type Props = {
  params: Promise<{ table: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { table } = await params;
  const tableNumber = Number(table);
  await connection();
  const restaurant = Number.isInteger(tableNumber)
    ? await resolveRestaurantForLexRoute(tableNumber)
    : null;
  return {
    title: "Menu",
    description: restaurant?.description ?? "Lexcore Solutions digital restaurant menu",
  };
}

export default async function LexTableMenuPage({ params }: Props) {
  await connection();
  const { table } = await params;
  const tableNumber = Number(table);

  if (!Number.isInteger(tableNumber) || tableNumber < 1) {
    notFound();
  }

  const data = await loadLexTableMenuPageData(tableNumber);
  if (!data) notFound();

  return (
    <Suspense>
      <CustomerMenu
        restaurant={data.restaurant}
        categories={data.categories}
        tableNumber={data.tableNumber}
        activeOrder={data.activeOrder}
      />
    </Suspense>
  );
}