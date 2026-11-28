"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  Table2,
  UtensilsCrossed,
  Tags,
  Users,
  BarChart3,
  Package,
  Footprints,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  CalendarClock,
  type LucideIcon,
} from "lucide-react";

export type NavKey =
  | "orders"
  | "tables"
  | "menu"
  | "walking-customer"
  | "reservations"
  | "categories"
  | "customers"
  | "reports"
  | "inventory"
  | "payments"
  | "profile"
  | "orders-link"
  | "kitchen";

const STORAGE_KEY = "crm-sidebar-collapsed";

const nav: { href: string; label: string; icon: LucideIcon; key: string }[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, key: "orders" },
  {
    href: "/dashboard/walking-customer",
    label: "Walk-in Customer",
    icon: Footprints,
    key: "walking-customer",
  },
  {
    href: "/dashboard/reservations",
    label: "Reservations",
    icon: CalendarClock,
    key: "reservations",
  },
  { href: "/dashboard/tables", label: "Tables", icon: Table2, key: "tables" },
  { href: "/dashboard/menu", label: "Menu", icon: UtensilsCrossed, key: "menu" },
  { href: "/dashboard/categories", label: "Categories", icon: Tags, key: "categories" },
  { href: "/dashboard/customers", label: "Customers", icon: Users, key: "customers" },
  { href: "/dashboard/reports", label: "Reports", icon: BarChart3, key: "reports" },
  { href: "/dashboard/inventory", label: "Inventory", icon: Package, key: "inventory" },
  { href: "/dashboard/profile", label: "Settings", icon: Settings, key: "profile" },
];

function isNavActive(active: NavKey, key: string) {
  if (active === "orders" || active === "orders-link" || active === "kitchen") {
    return key === "orders";
  }
  return key === active;
}

export function DashboardSidebar({
  active,
}: {
  active: NavKey;
  restaurantName?: string;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--dashboard-sidebar-width",
      collapsed ? "84px" : "268px"
    );
  }, [collapsed]);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        setCollapsed(localStorage.getItem(STORAGE_KEY) === "1");
      } catch {
        /* ignore */
      }
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  return (
    <aside
      className={`dashboard-sidebar fixed inset-y-0 left-0 z-50 hidden h-dvh min-h-0 flex-col border-r border-[var(--border)] bg-[var(--bg-sidebar)] backdrop-blur-2xl lg:flex ${
        ready ? "transition-[width] duration-200 ease-out" : ""
      } ${collapsed ? "w-[84px]" : "w-[268px]"}`}
      data-collapsed={collapsed}
      aria-label="Main navigation"
    >
      <div
        className={`flex items-center border-b border-white/10 py-4 ${
          collapsed ? "flex-col gap-2 px-2" : "gap-3 px-3.5"
        }`}
      >
        <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-xl border border-[var(--gold)]/40 bg-[var(--bg)] shadow-[var(--shadow)]">
          <Image
            src="/logo.png"
            alt="Cafe Foodizo"
            width={40}
            height={40}
            className="h-full w-full object-contain p-0.5"
            priority
          />
        </div>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-lg leading-tight text-[var(--gold-bright)]">
              Cafe Foodizo
            </p>
            <p className="text-[10px] uppercase tracking-[0.2em] text-[var(--text-dim)]">
              We Cook With Passion
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] text-[var(--text-muted)] transition hover:border-[var(--gold)]/50 hover:text-[var(--gold-bright)]"
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>
      </div>

      <nav
        className={`flex-1 space-y-0.5 overflow-y-auto overflow-x-hidden py-3 ${
          collapsed ? "px-1.5" : "px-2.5"
        }`}
      >
        {nav.map((item) => {
          const isActive = isNavActive(active, item.key);
          const Icon = item.icon;

          return (
            <Link
              key={item.key}
              href={item.href}
              title={collapsed ? item.label : undefined}
              aria-label={item.label}
              aria-current={isActive ? "page" : undefined}
              className={`group relative flex items-center rounded-xl text-[13px] transition duration-200 ${
                collapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2.5"
              } ${
                isActive
                  ? "bg-[var(--gold)]/15 font-semibold text-[var(--gold-bright)]"
                  : "text-[var(--text-muted)] hover:bg-[var(--gold)]/8 hover:text-[var(--text)]"
              }`}
            >
              {isActive && (
                <span
                  aria-hidden
                  className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-[var(--gold)]"
                />
              )}
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate leading-none">{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      {!collapsed && (
        <div className="border-t border-white/10 p-3.5">
          <div className="rounded-xl border border-[var(--gold)]/20 bg-white/[0.04] px-3 py-2.5 backdrop-blur-sm">
            <p className="text-[10px] uppercase tracking-[0.18em] text-white/35">Enterprise POS</p>
            <p className="mt-1 text-xs font-medium text-[var(--gold-champagne)]/90">Lexcore Solutions</p>
          </div>
        </div>
      )}
    </aside>
  );
}

export function DashboardMobileNav({ active }: { active: NavKey }) {
  return (
    <nav className="flex gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--bg-elevated)]/90 px-3 py-2 backdrop-blur-md lg:hidden">
      {nav.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          aria-current={isNavActive(active, item.key) ? "page" : undefined}
          className={`shrink-0 rounded-lg px-3 py-1.5 text-xs transition ${
            isNavActive(active, item.key)
              ? "bg-[var(--gold)]/20 font-semibold text-[var(--gold-bright)]"
              : "text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
