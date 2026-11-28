import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { OrderStatus } from "@/components/OrderStatus";

type Props = {
  params: Promise<{ slug: string; table: string; orderId: string }>;
};

export const dynamic = "force-dynamic";

export default async function OrderConfirmationPage({ params }: Props) {
  await connection();
  const { slug, table, orderId } = await params;

  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      restaurant: { slug },
    },
    select: {
      id: true,
      orderNumber: true,
      table: { select: { tableNumber: true } },
    },
  });

  if (!order || String(order.table.tableNumber) !== table) {
    notFound();
  }

  return (
    <Suspense fallback={<div className="menu-theme min-h-screen" />}>
      <OrderStatus
        orderId={order.id}
        orderNumber={order.orderNumber}
        slug={slug}
        tableNumber={order.table.tableNumber}
      />
    </Suspense>
  );
}
