"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  BellRing,
  Gift,
  Home,
  ReceiptText,
  Search,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";

export function padTable(tableNumber: number) {
  return String(tableNumber).padStart(2, "0");
}

type View = "home" | "menu" | "item" | "cart" | "checkout" | "rewards";

export function CustomerFrame({
  slug,
  brandName,
  tableNumber,
  view,
  cartCount,
  homeHref,
  menuHref,
  cartHref,
  rewardsHref,
  hideNavigation = false,
  onSearch,
  service,
  children,
}: {
  slug: string;
  brandName: string;
  tableNumber: number;
  view: View;
  cartCount: number;
  homeHref: string;
  menuHref: string;
  cartHref: string;
  rewardsHref: string;
  hideNavigation?: boolean;
  onSearch?: () => void;
  service?: {
    busy: "WAITER" | "BILL" | null;
    onWaiter: () => void;
    onBill: () => void;
  };
  children: React.ReactNode;
}) {
  const [serviceOpen, setServiceOpen] = useState(false);
  const serviceRef = useRef<HTMLDivElement>(null);
  const tableLabel = `Table ${padTable(tableNumber)}`;
  const menuActive = view === "menu" || view === "item";
  const cartActive = view === "cart" || view === "checkout";
  useEffect(() => {
    if (!serviceOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!serviceRef.current?.contains(event.target as Node)) setServiceOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setServiceOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [serviceOpen]);

  const links = [
    { href: homeHref, label: "Home", active: view === "home" },
    { href: menuHref, label: "Menu", active: menuActive },
    { href: cartHref, label: "Cart", active: cartActive },
    { href: rewardsHref, label: "Rewards", active: view === "rewards" },
  ];

  const tabs = [
    { href: homeHref, label: "Home", active: view === "home", icon: Home },
    { href: menuHref, label: "Menu", active: menuActive, icon: UtensilsCrossed },
    { href: cartHref, label: "Cart", active: cartActive, icon: ShoppingBag },
    { href: rewardsHref, label: "Rewards", active: view === "rewards", icon: Gift },
  ];

  return (
    <div className="menu-theme min-h-screen overflow-x-clip">
      <header
        className={`${hideNavigation ? "hidden " : ""}sticky top-0 z-40 border-b border-[var(--border)] bg-[rgba(255,253,249,0.9)] backdrop-blur-xl`}
      >
        <div className="page-shell mx-auto flex min-h-[var(--header-h)] max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <Link href={homeHref} className="flex min-w-0 items-center gap-3 rounded-full">
            <Image
              src="/logo.png"
              alt="Lexcore Solutions"
              width={44}
              height={44}
              className="h-11 w-11 shrink-0 rounded-full object-cover ring-1 ring-[var(--border)]"
              priority
            />
            <span className="min-w-0">
              <span className="font-display block text-xl leading-none tracking-tight text-[var(--text)]">
                {brandName}
              </span>
              <span className="mt-1 block whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
                {tableLabel}
                <span className="hidden sm:inline"> · Digital menu</span>
              </span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Customer sections">
            {links.map((link) => (
              <Link
                key={link.label}
                href={link.href}
                aria-current={link.active ? "page" : undefined}
                className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                  link.active
                    ? "bg-[var(--gold-soft)] text-[var(--gold-bright)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-soft)] hover:text-[var(--text)]"
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {onSearch && (
              <button
                type="button"
                onClick={onSearch}
                className="menu-icon-btn"
                aria-label="Search the menu"
                title="Search the menu"
              >
                <Search className="h-5 w-5" aria-hidden />
              </button>
            )}

            {service && (
              <div className="relative" ref={serviceRef}>
                <button
                  type="button"
                  onClick={() => setServiceOpen((open) => !open)}
                  className="menu-icon-btn"
                  aria-label="Call waiter or request the bill"
                  aria-expanded={serviceOpen}
                  aria-haspopup="menu"
                  title="Service"
                >
                  <BellRing className="h-5 w-5" aria-hidden />
                </button>
                {serviceOpen && (
                  <div
                    role="menu"
                    className="menu-card absolute right-0 top-[calc(100%+0.5rem)] z-50 w-60 animate-scale-in p-2"
                  >
                    <p className="px-2 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-dim)]">
                      Table service
                    </p>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={service.busy !== null}
                      onClick={() => {
                        setServiceOpen(false);
                        service.onWaiter();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left text-sm font-medium transition-colors hover:bg-[var(--bg-soft)] disabled:opacity-60"
                    >
                      <BellRing className="h-4 w-4 text-[var(--gold)]" aria-hidden />
                      {service.busy === "WAITER" ? "Calling waiter…" : "Call waiter"}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={service.busy !== null}
                      onClick={() => {
                        setServiceOpen(false);
                        service.onBill();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left text-sm font-medium transition-colors hover:bg-[var(--bg-soft)] disabled:opacity-60"
                    >
                      <ReceiptText className="h-4 w-4 text-[var(--gold)]" aria-hidden />
                      {service.busy === "BILL" ? "Requesting bill…" : "Request bill"}
                    </button>
                  </div>
                )}
              </div>
            )}

            <Link
              href={cartHref}
              className="menu-icon-btn relative"
              aria-label={cartCount > 0 ? `Cart, ${cartCount} items` : "Cart"}
              aria-current={cartActive ? "page" : undefined}
              title="Cart"
            >
              <ShoppingBag className="h-5 w-5" aria-hidden />
              {cartCount > 0 && (
                <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--gold-bright)] px-1 text-[10px] font-bold leading-none text-[#fffaf3]">
                  {cartCount > 99 ? "99+" : cartCount}
                </span>
              )}
            </Link>
          </div>
        </div>
      </header>

      <div
        className={`page-shell mx-auto w-full max-w-6xl px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8 lg:pt-8 ${
          hideNavigation
            ? "pb-8"
            : "pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:pb-12"
        }`}
      >
        {children}
      </div>

      {!hideNavigation && (
        <nav className="menu-bottom-nav" aria-label="Customer sections">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <Link
                key={tab.label}
                href={tab.href}
                className="menu-tab relative"
                aria-current={tab.active ? "page" : undefined}
              >
                <Icon aria-hidden />
                <span>{tab.label}</span>
                {tab.label === "Cart" && cartCount > 0 && (
                  <span className="menu-tab-badge">{cartCount > 9 ? "9+" : cartCount}</span>
                )}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
