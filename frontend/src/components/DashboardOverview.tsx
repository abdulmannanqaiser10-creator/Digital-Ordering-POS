"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Banknote,
  ClipboardList,
  Package,
  Users,
  TrendingUp,
  CalendarDays,
  CalendarRange,
} from "lucide-react";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";
import { customerDisplayName, formatMoney, statusLabel } from "@/lib/utils";

type StatsPayload = {
  totalRevenue: number;
  revenueOrderCount: number;
  totalOrders: number;
  productCount: number;
  customerCount: number;
  today: { sales: number; orders: number };
  week: { sales: number; orders: number };
  month: { sales: number; orders: number };
  recentOrders: {
    id: string;
    orderNumber: string;
    customerName: string;
    total: number;
    status: string;
    createdAt: string;
    orderType: string;
  }[];
  bestSellers: { name: string; quantity: number; revenue: number }[];
  categoryPerformance: { id: string; name: string; quantity: number; revenue: number }[];
};

const CHART_COLORS = [
  "var(--chart-teal)",
  "var(--chart-coral)",
  "var(--chart-blue)",
  "var(--chart-violet)",
  "var(--chart-emerald)",
  "var(--chart-amber)",
];

function timeLabel(iso: string) {
  return new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "short",
  }).format(new Date(iso));
}

function MetricCard({
  label,
  value,
  sub,
  icon: Icon,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: typeof Banknote;
  accent: string;
}) {
  return (
    <div className="card relative overflow-hidden p-4 sm:p-5">
      <div
        aria-hidden
        className="absolute -right-4 -top-4 h-20 w-20 rounded-full opacity-[0.12]"
        style={{ background: accent }}
      />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
            {label}
          </p>
          <p className="font-display mt-1.5 truncate text-2xl text-[var(--gold-bright)] sm:text-[1.65rem]">
            {value}
          </p>
          {sub && <p className="mt-1 text-xs text-[var(--text-dim)]">{sub}</p>}
        </div>
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
          style={{ background: `${accent}18`, color: accent }}
        >
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </div>
  );
}

function BarChart({
  items,
  valueKey,
}: {
  items: { name: string; quantity: number; revenue: number }[];
  valueKey: "quantity" | "revenue";
}) {
  const max = Math.max(...items.map((i) => i[valueKey]), 1);

  return (
    <div className="space-y-3">
      {items.map((item, i) => {
        const pct = Math.round((item[valueKey] / max) * 100);
        const color = CHART_COLORS[i % CHART_COLORS.length];
        return (
          <div key={item.name}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-medium text-[var(--text)]">{item.name}</span>
              <span className="shrink-0 text-xs text-[var(--text-muted)]">
                {valueKey === "quantity"
                  ? `${item.quantity} sold`
                  : formatMoney(item.revenue)}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-soft)]">
              <div
                className="h-full rounded-full transition-[width] duration-500"
                style={{ width: `${pct}%`, background: color }}
              />
            </div>
          </div>
        );
      })}
      {items.length === 0 && (
        <p className="text-sm text-[var(--text-muted)]">No sales data yet.</p>
      )}
    </div>
  );
}

function useDashboardStats() {
  const [data, setData] = useState<StatsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const stats = await apiJson<StatsPayload>("/api/dashboard/stats");
      setData(stats);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load dashboard stats.");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  return { data, loading, retrying, error, load, setRetrying };
}

/** Best Seller Categories + Performance — shown below Recent Orders. */
export function DashboardPerformanceSection() {
  const { data, loading, retrying, error, load, setRetrying } = useDashboardStats();

  if (loading) return <LoadingBlock label="Loading performance…" />;

  if (!data) {
    return (
      <ErrorBlock
        message={error ?? "Dashboard stats unavailable."}
        onRetry={() => {
          setRetrying(true);
          load();
        }}
        retrying={retrying}
      />
    );
  }

  return (
    <div className="animate-fade-up space-y-6">
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-xl text-[var(--gold-bright)] sm:text-2xl">
            Best Seller Categories Performance
          </h2>
          <p className="mt-0.5 text-sm text-[var(--text-muted)]">
            Top categories, best sellers, and café performance
          </p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="card p-4 sm:p-5">
            <h3 className="font-display text-lg text-[var(--text)]">Category performance</h3>
            <p className="mb-4 text-xs text-[var(--text-muted)]">Revenue by menu category</p>
            <BarChart items={data.categoryPerformance} valueKey="revenue" />
          </div>
          <div className="card p-4 sm:p-5">
            <h3 className="font-display text-lg text-[var(--text)]">Best sellers</h3>
            <p className="mb-4 text-xs text-[var(--text-muted)]">Top items by quantity sold</p>
            <BarChart items={data.bestSellers} valueKey="quantity" />
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Total revenue"
            value={formatMoney(data.totalRevenue)}
            sub={`${data.revenueOrderCount} completed orders`}
            icon={Banknote}
            accent="var(--chart-emerald)"
          />
          <MetricCard
            label="Total orders"
            value={String(data.totalOrders)}
            sub="All non-cancelled"
            icon={ClipboardList}
            accent="var(--chart-blue)"
          />
          <MetricCard
            label="Products"
            value={String(data.productCount)}
            sub="Menu items"
            icon={Package}
            accent="var(--chart-violet)"
          />
          <MetricCard
            label="Customers"
            value={String(data.customerCount)}
            sub="In database"
            icon={Users}
            accent="var(--chart-coral)"
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <MetricCard
            label="Today"
            value={formatMoney(data.today.sales)}
            sub={`${data.today.orders} orders`}
            icon={TrendingUp}
            accent="var(--gold-dim)"
          />
          <MetricCard
            label="This week"
            value={formatMoney(data.week.sales)}
            sub={`${data.week.orders} orders`}
            icon={CalendarDays}
            accent="var(--chart-teal)"
          />
          <MetricCard
            label="This month"
            value={formatMoney(data.month.sales)}
            sub={`${data.month.orders} orders`}
            icon={CalendarRange}
            accent="var(--chart-amber)"
          />
        </div>
      </section>
    </div>
  );
}

/** @deprecated Use DashboardPerformanceSection */
export function DashboardOverview() {
  return <DashboardPerformanceSection />;
}

/** Recent orders table — rendered below Live Orders on the dashboard. */
export function RecentOrdersSection() {
  const { data, loading, retrying, error, load, setRetrying } = useDashboardStats();

  if (loading) return <LoadingBlock label="Loading recent orders…" />;

  if (!data) {
    return (
      <ErrorBlock
        message={error ?? "Could not load recent orders."}
        onRetry={() => {
          setRetrying(true);
          load();
        }}
        retrying={retrying}
      />
    );
  }

  return (
    <section className="card overflow-hidden">
      <div className="border-b border-[var(--border)] px-4 py-3 sm:px-5">
        <h2 className="font-display text-xl text-[var(--gold-bright)] sm:text-2xl">Recent Orders</h2>
        <p className="text-xs text-[var(--text-muted)]">Latest 8 across the café</p>
      </div>
      {data.recentOrders.length === 0 ? (
        <p className="px-4 py-8 text-center text-sm text-[var(--text-muted)] sm:px-5">
          No orders yet.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--bg-soft)]/60 text-xs uppercase tracking-wider text-[var(--text-muted)]">
                <th className="px-4 py-2.5 font-medium sm:px-5">Order</th>
                <th className="px-4 py-2.5 font-medium">Customer</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">When</th>
                <th className="px-4 py-2.5 font-medium text-right sm:px-5">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.recentOrders.map((o) => (
                <tr
                  key={o.id}
                  className="border-b border-[var(--border)]/70 last:border-0 hover:bg-[var(--bg-soft)]/40"
                >
                  <td className="px-4 py-3 font-medium text-[var(--gold-bright)] sm:px-5">
                    #{o.orderNumber}
                  </td>
                  <td className="px-4 py-3 text-[var(--text)]">
                    {customerDisplayName(o.customerName) || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex rounded-md bg-[var(--gold)]/15 px-2 py-0.5 text-xs font-medium text-[var(--gold-bright)]">
                      {statusLabel(o.status)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-[var(--text-muted)]">{timeLabel(o.createdAt)}</td>
                  <td className="px-4 py-3 text-right font-medium text-[var(--text)] sm:px-5">
                    {formatMoney(o.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
