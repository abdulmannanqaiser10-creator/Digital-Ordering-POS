"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Gift } from "lucide-react";
import { COFFEE } from "@/lib/coffee";
import { orderFlowPaths } from "@/lib/order-pricing";
import { pointsForOrder } from "@/lib/rewards-client";

export function ThankYou({
  slug,
  tableNumber,
  orderId,
}: {
  slug: string;
  tableNumber: number;
  orderId: string;
}) {
  const paths = orderFlowPaths(slug, tableNumber);
  const [points, setPoints] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    pointsForOrder(slug, orderId)
      .then((earned) => {
        if (!cancelled && earned !== null) setPoints(earned);
      })
      .catch(() => {
        // Keep the card hidden until real points come back from the server.
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, slug]);

  return (
    <div className="menu-theme relative min-h-screen overflow-hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={COFFEE.interior} alt="" className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-black/55" />
      <div className="relative mx-auto flex min-h-screen w-full max-w-lg flex-col items-center justify-center px-5 py-12 text-center text-white">
        <span className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-black ring-2 ring-[var(--champagne)]/70">
          <Image
            src="/logo.png"
            alt="Café Foodizo"
            width={84}
            height={84}
            className="h-20 w-20 object-contain"
            priority
          />
        </span>
        <h1 className="font-display mt-6 text-5xl sm:text-6xl">Thank You!</h1>
        <p className="mt-3 text-sm text-white/85 sm:text-base">Your support keeps us going.</p>
        {points !== null && (
          <div className="mt-8 w-full rounded-[1.5rem] bg-[var(--bg-card)] px-5 py-5 text-left text-[var(--text)] shadow-[var(--shadow)]">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--gold)]/15 text-[var(--gold)]">
                <Gift className="h-5 w-5" aria-hidden />
              </span>
              <p className="text-sm leading-relaxed sm:text-base">
                You&apos;ve earned <span className="font-semibold">{points} Points</span> with this order.
              </p>
            </div>
            <Link href={paths.home} className="menu-btn mt-5">
              Back to Home Page
            </Link>
          </div>
        )}
        <p className="mt-8 text-xs uppercase tracking-[0.18em] text-white/80">We Cook With Passion</p>
        <LeafFlourish />
        <p className="font-script mt-2 text-4xl text-[#f3e0c2]">Good Food Good Vibes</p>
      </div>
    </div>
  );
}

function LeafFlourish() {
  return (
    <svg aria-hidden viewBox="0 0 180 48" className="mt-6 h-12 w-44 text-[#e6d3b3]">
      <path d="M90 40c-8-14-22-22-40-24 12 6 20 14 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M90 40c8-14 22-22 40-24-12 6-20 14-24 24" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M90 42c-2-16 4-28 16-36" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M90 42c2-16-4-28-16-36" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="90" cy="42" r="2" fill="currentColor" />
    </svg>
  );
}
