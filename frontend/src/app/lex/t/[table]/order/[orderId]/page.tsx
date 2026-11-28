import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { OrderStatus } from "@/components/OrderStatus";
import { resolveRestaurantForLexRoute } from "@/lib/restaurant-resolve";

type Props = {
  params: Promise<{ table: string; orderId: string }>;
};

export const dynamic = "force-dynamic";

export default async function LexOrderConfirmationPage({ params }: Props) {
  await connection();
  const { table, orderId } = await params;
  const tableNumber = Number(table);
  if (!Number.isInteger(tableNumber) || tableNumber < 1) notFound();

  const restaurant = await resolveRestaurantForLexRoute(tableNumber);
  if (!restaurant) notFound();

  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      restaurantId: restaurant.id,
    },
    select: {
      id: true,
      orderNumber: true,
      table: { select: { tableNumber: true } },
    },
  });

  if (!order || order.table.tableNumber !== tableNumber) {
    notFound();
  }

  return (
    <Suspense fallback={<div className="menu-theme min-h-screen" />}>
      <OrderStatus
        orderId={order.id}
        orderNumber={order.orderNumber}
        slug={restaurant.slug}
        tableNumber={order.table.tableNumber}
      />
    </Suspense>
  );
}