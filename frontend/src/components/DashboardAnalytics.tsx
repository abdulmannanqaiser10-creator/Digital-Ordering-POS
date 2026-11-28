"use client";

import { useCallback, useEffect, useState } from "react";
import { format } from "date-fns";
import {
  Package,
  ShoppingBag,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { apiJson } from "@/lib/api";
import { formatMoney } from "@/lib/utils";

type StatsPayload = {
  totals: {
    todayOrders: number;
    todayRevenue: number;
    weekOrders: number;
    weekRevenue: number;
    monthOrders: number;
    monthRevenue: number;
    products: number;
    customers: number;
  };
  dailySales: { label: string; orders: number; revenue: number }[];
  categoryPerformance: { name: string; revenue: number; quantity: number }[];
  bestSellers: { name: string; quantity: number; revenue: number }[];
  recentTransactions: {
    id: string;
    orderNumber: string;
    customerName: string;
    total: number;
    status: string;
    createdAt: string;
    tableNumber: number;
  }[];
};

const CHART_COLORS = ["#D4AF57", "#7358D4", "#1FAFC6", "#149A64", "#12224F", "#E8913A", "#D4537E", "#0F9B8E"];

export function DashboardAnalytics() {
  const [stats, setStats] = useState<StatsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<StatsPayload>("/api/dashboard/stats", { cache: "no-store" });
      setStats(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load analytics.");
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    const interval = setInterval(() => void load(), 60_000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [load]);

  if (error && !stats) {
    return (
      <div className="rounded-2xl border border-[var(--danger)]/20 bg-[var(--danger)]/5 px-4 py-3 text-sm text-[var(--danger)]">
        {error}
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-[var(--bg-soft)]" />
        ))}
      </div>
    );
  }

  const { totals, dailySales, categoryPerformance, bestSellers, recentTransactions } = stats;
  const maxRevenue = Math.max(...dailySales.map((d) => d.revenue), 1);
  const maxCat = Math.max(...categoryPerformance.map((c) => c.revenue), 1);

  const overview = [
    {
      label: "Weekly Revenue",
      value: formatMoney(totals.weekRevenue),
      sub: `${totals.weekOrders} orders · 7 days`,
      icon: Wallet,
      tone: "bg-[#fff6e2] text-[#B8943F]",
      wash: "from-[#fffaf0] to-white",
      accent: "#D4AF57",
    },
    {
      label: "Monthly Revenue",
      value: formatMoney(totals.monthRevenue),
      sub: `${totals.monthOrders} orders · 30 days`,
      icon: TrendingUp,
      tone: "bg-[#E8EEFA] text-[#12224F]",
      wash: "from-[#eef2fb] to-white",
      accent: "#12224F",
    },
    {
      label: "Products",
      value: String(totals.products),
      sub: "Available menu items",
      icon: Package,
      tone: "bg-[#E4F7FA] text-[#158A9C]",
      wash: "from-[#eefafc] to-white",
      accent: "#1FAFC6",
    },
    {
      label: "Customers",
      value: String(totals.customers),
      sub: "In your CRM",
      icon: Users,
      tone: "bg-[#F1ECFB] text-[#7358D4]",
      wash: "from-[#f6f2fd] to-white",
      accent: "#7358D4",
    },
  ];

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {overview.map((card) => {
          const Icon = card.icon;
          return (
            <article
              key={card.label}
              className={`ui-card ui-card-accent relative overflow-hidden bg-gradient-to-br ${card.wash} p-5`}
            >
              <div className="flex items-center justify-between pl-2">
                <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${card.tone}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: card.accent, boxShadow: `0 0 0 4px ${card.accent}22` }}
                />
              </div>
              <p className="mt-3 pl-2 text-sm font-medium text-[var(--text-muted)]">{card.label}</p>
              <p className="mt-1 pl-2 font-display text-2xl font-bold tabular-nums text-[var(--navy)]">
                {card.value}
              </p>
              <p className="mt-2 pl-2 text-xs text-[var(--text-dim)]">{card.sub}</p>
            </article>
          );
        })}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="ui-card p-5 sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--navy)]">Sales performance</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">Daily revenue · last 7 days</p>
            </div>
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--gold)]/15 text-[var(--gold-dim)]">
              <ShoppingBag className="h-4 w-4" />
            </span>
          </div>
          <div className="flex h-44 items-end gap-2 sm:gap-3">
            {dailySales.map((day, i) => {
              const height = Math.max(8, Math.round((day.revenue / maxRevenue) * 100));
              return (
                <div key={day.label} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                  <span className="text-[10px] font-semibold tabular-nums text-[var(--text-dim)]">
                    {day.revenue > 0 ? formatMoney(day.revenue).replace(/\.00$/, "") : "—"}
                  </span>
                  <div
                    className="w-full rounded-t-xl transition-all duration-500"
                    style={{
                      height: `${height}%`,
                      background: `linear-gradient(180deg, ${CHART_COLORS[i % CHART_COLORS.length]} 0%, ${CHART_COLORS[(i + 1) % CHART_COLORS.length]} 100%)`,
                      minHeight: 8,
                      boxShadow: `0 10px 18px -14px ${CHART_COLORS[i % CHART_COLORS.length]}`,
                    }}
                    title={`${day.label}: ${formatMoney(day.revenue)} · ${day.orders} orders`}
                  />
                  <span className="text-[11px] font-medium text-[var(--text-muted)]">{day.label}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="ui-card p-5 sm:p-6">
          <div className="mb-5">
            <h2 className="font-display text-lg font-bold text-[var(--navy)]">Category performance</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">Revenue share · last 30 days</p>
          </div>
          {categoryPerformance.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--text-dim)]">No category sales yet.</p>
          ) : (
            <ul className="space-y-3">
              {categoryPerformance.map((cat, i) => (
                <li key={cat.name}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium text-[var(--text)]">{cat.name}</span>
                    <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                      {formatMoney(cat.revenue)}
                    </span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[var(--bg-soft)]">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${Math.max(4, Math.round((cat.revenue / maxCat) * 100))}%`,
                        background: CHART_COLORS[i % CHART_COLORS.length],
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="ui-card p-5 sm:p-6">
          <h2 className="font-display text-lg font-bold text-[var(--navy)]">Best-selling products</h2>
          <p className="mb-4 text-xs text-[var(--text-muted)]">Top items by quantity · 30 days</p>
          {bestSellers.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-dim)]">No sales data yet.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {bestSellers.map((item, i) => (
                <li key={item.name} className="flex items-center gap-3 py-3">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white shadow-sm"
                    style={{ background: CHART_COLORS[i % CHART_COLORS.length] }}
                  >
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-[var(--text)]">{item.name}</p>
                    <p className="text-xs text-[var(--text-dim)]">{item.quantity} sold</p>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-[var(--gold-bright)]">
                    {formatMoney(item.revenue)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="ui-card overflow-hidden p-5 sm:p-6">
          <h2 className="font-display text-lg font-bold text-[var(--navy)]">Recent transactions</h2>
          <p className="mb-4 text-xs text-[var(--text-muted)]">Latest orders across all tables</p>
          {recentTransactions.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-dim)]">No transactions yet.</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
              <table className="ui-table min-w-[420px] text-left text-sm">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Status</th>
                    <th className="text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {recentTransactions.map((tx) => (
                    <tr key={tx.id}>
                      <td>
                        <p className="font-semibold text-[var(--navy)]">{tx.orderNumber}</p>
                        <p className="text-[11px] text-[var(--text-dim)]">
                          {format(new Date(tx.createdAt), "dd MMM · hh:mm a")}
                        </p>
                      </td>
                      <td className="text-[var(--text-muted)]">{tx.customerName}</td>
                      <td>
                        <span className="ui-badge ui-badge-navy">{tx.status}</span>
                      </td>
                      <td className="text-right font-bold tabular-nums text-[var(--gold-bright)]">
                        {formatMoney(tx.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
