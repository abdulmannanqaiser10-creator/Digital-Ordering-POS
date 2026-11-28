"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Gift } from "lucide-react";
import { detectOrderFlowStyle, orderFlowPaths } from "@/lib/order-pricing";
import { rewardsEntryPath, loadRewardCatalog, readRewardSession } from "@/lib/rewards-client";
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
  const pathname = usePathname();
  const routeStyle = detectOrderFlowStyle(pathname);
  const homeHref = orderFlowPaths(slug, tableNumber, routeStyle).home;
  const [signedIn] = useState(() => Boolean(readRewardSession(slug)));
  const [welcomeBonus, setWelcomeBonus] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadRewardCatalog(slug)
      .then((catalog) => {
        if (!cancelled) setWelcomeBonus(catalog.program?.enabled ? catalog.program.welcomeBonusPoints : 0);
      })
      .catch(() => {
        // Bonus is only shown when it comes from the server.
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  return (
    <main className="menu-theme flex min-h-screen items-center justify-center px-4 py-8">
      <section className="w-full max-w-md text-center">
        <h1 className="font-display text-4xl sm:text-5xl">Order is Confirmed</h1>
        <p className="mt-3 text-sm text-[var(--text-muted)]">
          Your order has been sent to the kitchen.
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

        {!signedIn && welcomeBonus !== null && welcomeBonus > 0 && (
          <div className="menu-card mt-4 border border-[var(--gold)] p-4 text-left">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#f3eadf] text-[var(--gold)]">
                <Gift className="h-5 w-5" aria-hidden />
              </span>
              <p className="text-sm leading-relaxed">
                Enjoyed your order? Create your rewards account and get{" "}
                <span className="font-semibold text-[var(--gold-bright)]">
                  {welcomeBonus} bonus points
                </span>
                !
              </p>
            </div>
          </div>
        )}

        <div className="mt-6 grid gap-3">
          <button
            type="button"
            className="menu-btn"
            onClick={() => router.push(rewardsEntryPath(slug, tableNumber, orderId, routeStyle))}
          >
            {signedIn ? "View My Rewards" : welcomeBonus !== null && welcomeBonus > 0 ? `Create Account · Get ${welcomeBonus} Points` : "Create Rewards Account"}
          </button>
          <Link href={homeHref} className="menu-btn-secondary">
            Back to Home Page
          </Link>
        </div>
      </section>
    </main>
  );
}
