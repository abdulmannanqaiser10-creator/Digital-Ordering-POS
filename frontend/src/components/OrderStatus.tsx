"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { orderFlowPaths } from "@/lib/order-pricing";
import { padTable } from "@/components/customer/CustomerFrame";

export function OrderStatus({
  orderId,
  orderNumber,
  slug,
  tableNumber,
}: {
  orderId: string;
  orderNumber: string;
  slug: string;
  tableNumber: number;
}) {
  const router = useRouter();
  const homeHref = orderFlowPaths(slug, tableNumber).home;

  return (
    <main className="menu-theme flex min-h-screen items-center justify-center px-4 py-8">
      <section className="w-full max-w-md text-center">
        <h1 className="font-display text-4xl sm:text-5xl">Order is Confirmed</h1>
        <p className="mt-3 text-sm text-[var(--text-muted)]">
          Your order has been sent to the Café Foodizo kitchen.
        </p>

        <dl className="menu-card mt-6 grid gap-4 p-5 text-left">
          <div>
            <dt className="text-sm text-[var(--text-muted)]">Order ID</dt>
            <dd className="font-display mt-1 text-2xl">{orderNumber}</dd>
          </div>
          <div>
            <dt className="text-sm text-[var(--text-muted)]">Table Number</dt>
            <dd className="mt-1 font-semibold">TABLE {padTable(tableNumber)}</dd>
          </div>
          <div>
            <dt className="text-sm text-[var(--text-muted)]">Estimated Preparation Time</dt>
            <dd className="mt-1 font-semibold">15–25 minutes</dd>
          </div>
        </dl>

        <div className="mt-6 grid gap-3">
          <button type="button" className="menu-btn" onClick={() => router.push(homeHref)}>
            Back to Home Page
          </button>
          <Link href={homeHref} className="menu-btn-secondary">
            Browse Menu
          </Link>
        </div>
      </section>
    </main>
  );
}
