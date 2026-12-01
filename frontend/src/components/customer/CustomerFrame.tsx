"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  BellRing,
  Home,
  ReceiptText,
  Search,
  ShoppingBag,
  UtensilsCrossed,
} from "lucide-react";

export function padTable(tableNumber: number) {
  return String(tableNumber).padStart(2, "0");
}

type View = "home" | "menu" | "item" | "cart" | "checkout" | "rewards" | "thanks" | "track" | "live";

export function CustomerFrame({
  slug,
  tableNumber,
  view,
  cartCount,
  homeHref,
  menuHref,
  cartHref,
  restaurantName,
  hideNavigation = false,
  onSearch,
  service,
  children,
}: {
  slug: string;
  tableNumber: number;
  view: View;
  cartCount: number;
  homeHref: string;
  menuHref: string;
  cartHref: string;
  restaurantName?: string | null;
  hideNavigation?: boolean;
  onSearch?: () => void;
  service?: {
    busy: "WAITER" | "BILL" | null;
    onWaiter: () => void;
    onBill: () => void;
  };
  children: React.ReactNode;
}) {
  void slug;
  const [serviceOpen, setServiceOpen] = useState(false);
  const serviceRef = useRef<HTMLDivElement>(null);
  const brandName = restaurantName?.trim() || "Café Foodizo";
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
  ];

  const tabs = [
    { href: homeHref, label: "Home", active: view === "home", icon: Home },
    { href: menuHref, label: "Menu", active: menuActive, icon: UtensilsCrossed },
    { href: cartHref, label: "Cart", active: cartActive, icon: ShoppingBag },
  ];

  return (
    <div className="menu-theme min-h-screen overflow-x-clip">
      <header
        className={`${hideNavigation ? "hidden " : ""}sticky top-0 z-40 border-b border-[var(--border)] bg-[rgba(20,20,20,0.94)] text-[var(--text)] backdrop-blur-xl`}
      >
        <div className="page-shell mx-auto flex min-h-[var(--header-h)] max-w-6xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <Link href={homeHref} className="flex min-w-0 items-center gap-3 rounded-full">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-black ring-1 ring-[var(--gold)]/50">
              <Image
                src="/logo.png"
                alt={brandName}
                width={44}
                height={44}
                className="h-11 w-11 object-contain"
                priority
              />
            </span>
            <span className="min-w-0">
              <span className="font-display block truncate text-xl leading-none tracking-tight text-[var(--champagne)]">
                {brandName}
              </span>
              <span className="mt-1 block whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
                {tableLabel}
                <span className="hidden sm:inline"> · We Cook With Passion</span>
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
                    ? "bg-[var(--gold)]/20 text-[var(--champagne)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--gold-soft)] hover:text-[var(--gold-bright)]"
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
                    className="menu-card absolute right-0 top-[calc(100%+0.5rem)] z-50 w-60 animate-scale-in p-2 text-[var(--text)]"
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
                <span className="absolute -right-1 -top-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--gold)] px-1 text-[10px] font-bold leading-none text-[var(--on-gold)]">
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

      <footer className="border-t border-[var(--border)] px-4 py-8 sm:px-6 lg:px-8">
        <div className="page-shell mx-auto max-w-6xl text-center">
          <p className="font-display text-lg text-[var(--champagne)]">{brandName}</p>
          <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-[var(--text-muted)]">
            We Cook With Passion
          </p>
          <p className="mt-4 text-xs text-[var(--text-dim)]">
            Powered by Lexcore Solutions
          </p>
        </div>
      </footer>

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
