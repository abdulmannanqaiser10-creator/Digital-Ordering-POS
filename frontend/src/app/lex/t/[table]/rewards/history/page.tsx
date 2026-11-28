import { Suspense } from "react";
import { notFound } from "next/navigation";
import { RewardsApp } from "@/components/rewards/RewardsApp";
import { resolveRestaurantForLexRoute } from "@/lib/restaurant-resolve";

type Props = { params: Promise<{ table: string }> };

export default async function LexRewardsHistoryPage({ params }: Props) {
  const { table } = await params;
  const tableNumber = Number(table);
  if (!Number.isInteger(tableNumber) || tableNumber < 1) notFound();

  const restaurant = await resolveRestaurantForLexRoute(tableNumber);
  if (!restaurant) notFound();

  return (
    <Suspense fallback={<div className="menu-theme min-h-screen" />}>
      <RewardsApp slug={restaurant.slug} brandName={restaurant.name} tableNumber={tableNumber} view="history" />
    </Suspense>
  );
}