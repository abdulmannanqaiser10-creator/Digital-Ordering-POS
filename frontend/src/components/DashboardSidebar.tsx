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
  Gift,
  ConciergeBell,
  type LucideIcon,
} from "lucide-react";

export type NavKey =
  | "orders"
  | "tables"
  | "menu"
  | "walking-customer"
  | "categories"
  | "customers"
  | "rewards"
  | "waiters"
  | "reports"
  | "inventory"
  | "payments"
  | "profile"
  | "orders-link"
  | "kitchen";

const STORAGE_KEY = "crm-sidebar-collapsed";

const nav: { href: string; label: string; icon: LucideIcon; key: string; section?: string }[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, key: "orders", section: "Overview" },
  {
    href: "/dashboard/walking-customer",
    label: "Walk-in Customer",
    icon: Footprints,
    key: "walking-customer",
    section: "Operations",
  },
  { href: "/dashboard/tables", label: "Tables", icon: Table2, key: "tables" },
  { href: "/dashboard/menu", label: "Menu", icon: UtensilsCrossed, key: "menu" },
  { href: "/dashboard/categories", label: "Categories", icon: Tags, key: "categories" },
  { href: "/dashboard/customers", label: "Customers", icon: Users, key: "customers", section: "CRM" },
  { href: "/dashboard/rewards", label: "Rewards & Loyalty", icon: Gift, key: "rewards" },
  { href: "/dashboard/waiters", label: "Waiter Management", icon: ConciergeBell, key: "waiters" },
  { href: "/dashboard/reports", label: "Reports", icon: BarChart3, key: "reports", section: "Insights" },
  { href: "/dashboard/inventory", label: "Inventory", icon: Package, key: "inventory" },
  { href: "/dashboard/profile", label: "Settings", icon: Settings, key: "profile", section: "System" },
];

function isNavActive(active: NavKey, key: string) {
  if (active === "orders" || active === "orders-link" || active === "kitchen") {
    return key === "orders";
  }
  return key === active;
}

export function DashboardSidebar({
  active,
  restaurantName,
}: {
  active: NavKey;
  restaurantName: string;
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
      className={`dashboard-sidebar fixed inset-y-0 left-0 z-50 hidden h-dvh min-h-0 flex-col border-r border-white/10 lg:flex ${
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
        <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-2xl border border-[var(--gold)]/45 bg-white/5 shadow-[0_8px_24px_-12px_rgba(212,175,87,0.65)]">
          <Image
            src="/logo.png"
            alt="Lexcore Solutions"
            width={44}
            height={44}
            className="h-full w-full object-contain p-0.5"
            priority
          />
        </div>
        {!collapsed && (
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-[15px] font-bold leading-tight tracking-[0.12em] text-[var(--gold-champagne)]">
              LEXCORE
            </p>
            <p className="mt-0.5 truncate text-[10px] uppercase tracking-[0.2em] text-white/50">
              {restaurantName || "Solutions"}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-white/70 transition hover:border-[var(--gold)]/50 hover:bg-white/10 hover:text-[var(--gold-champagne)]"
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
        {nav.map((item, index) => {
          const isActive = isNavActive(active, item.key);
          const Icon = item.icon;
          const showSection =
            !collapsed &&
            item.section &&
            (index === 0 || nav[index - 1]?.section !== item.section);

          return (
            <div key={item.key}>
              {showSection && (
                <p className="mb-1.5 mt-3.5 px-3 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/30 first:mt-0">
                  {item.section}
                </p>
              )}
              <Link
                href={item.href}
                title={collapsed ? item.label : undefined}
                aria-label={item.label}
                aria-current={isActive ? "page" : undefined}
                className={`group relative flex items-center rounded-xl text-[13px] transition duration-200 ${
                  collapsed ? "justify-center px-2 py-2.5" : "gap-3 px-3 py-2.5"
                } ${
                  isActive
                    ? "bg-gradient-to-r from-[var(--gold)]/25 via-[var(--gold)]/12 to-transparent font-semibold text-[var(--gold-champagne)] shadow-[inset_3px_0_0_0_var(--gold)]"
                    : "text-white/65 hover:bg-white/[0.07] hover:text-white"
                }`}
              >
                <span
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${
                    isActive
                      ? "bg-[var(--gold)]/20 text-[var(--gold-champagne)]"
                      : "bg-white/5 text-white/70 group-hover:bg-white/10 group-hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                {!collapsed && <span className="truncate leading-none">{item.label}</span>}
              </Link>
            </div>
          );
        })}
      </nav>

      {!collapsed && (
        <div className="border-t border-white/10 p-3.5">
          <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-[0.18em] text-white/35">Enterprise POS</p>
            <p className="mt-1 text-xs font-medium text-white/70">Lexcore Solutions</p>
          </div>
        </div>
      )}
    </aside>
  );
}

export function DashboardMobileNav({ active }: { active: NavKey }) {
  return (
    <nav className="flex gap-1.5 overflow-x-auto border-t border-[var(--border)]/70 bg-white/70 px-3 py-2.5 lg:hidden">
      {nav.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          aria-current={isNavActive(active, item.key) ? "page" : undefined}
          className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
            isNavActive(active, item.key)
              ? "bg-[var(--navy)] text-[var(--gold-champagne)] shadow-sm"
              : "bg-[var(--bg-soft)] text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
