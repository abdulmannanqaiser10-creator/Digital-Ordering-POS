"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  ClipboardList,
  Package,
  TrendingUp,
  Users,
  Wallet,
  Coins,
  PiggyBank,
  ConciergeBell,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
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
    prevMonthRevenue: number;
    products: number;
    customers: number;
    staff: number;
    pendingTasks: number;
    expenses: number;
    prevExpenses: number;
    cogs: number;
    netProfit: number;
    revenueChangePct: number;
    expenseChangePct: number;
    profitChangePct: number;
  };
  dailySales: { label: string; orders: number; revenue: number }[];
  monthlyTrend: { label: string; orders: number; revenue: number }[];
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

const CHART_COLORS = [
  "#C6A15B",
  "#3D3834",
  "#A88845",
  "#3F8F6B",
  "#3C6E9F",
  "#C98A2B",
  "#B4443C",
  "#7A6498",
];

function TrendBadge({ pct }: { pct: number }) {
  const up = pct >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
        up
          ? "bg-[var(--success)]/12 text-[var(--success)]"
          : "bg-[var(--danger)]/12 text-[var(--danger)]"
      }`}
    >
      <Icon className="h-3 w-3" />
      {Math.abs(pct)}%
    </span>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number; color?: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-xs shadow-[var(--shadow-lift)] backdrop-blur-md">
      {label && <p className="mb-1 font-semibold text-[var(--text)]">{label}</p>}
      {payload.map((p, i) => (
        <p key={i} className="tabular-nums text-[var(--text-muted)]">
          <span style={{ color: p.color }}>{p.name}: </span>
          {typeof p.value === "number" ? formatMoney(p.value) : p.value}
        </p>
      ))}
    </div>
  );
}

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

  const pieData = useMemo(() => {
    if (!stats) return [];
    return stats.categoryPerformance.map((c, i) => ({
      name: c.name,
      value: c.revenue,
      color: CHART_COLORS[i % CHART_COLORS.length],
    }));
  }, [stats]);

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
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-[var(--bg-soft)]" />
        ))}
      </div>
    );
  }

  const { totals, dailySales, monthlyTrend, categoryPerformance, bestSellers, recentTransactions } =
    stats;

  const overview = [
    {
      label: "Total Revenue",
      value: formatMoney(totals.monthRevenue),
      sub: `${totals.monthOrders} orders · 30 days`,
      icon: Wallet,
      tone: "bg-[var(--gold-soft)] text-[var(--gold-dim)]",
      accent: "var(--gold)",
      trend: totals.revenueChangePct,
    },
    {
      label: "Total Expenses",
      value: formatMoney(totals.expenses),
      sub: `COGS ${formatMoney(totals.cogs)} recorded`,
      icon: Coins,
      tone: "bg-[var(--warning)]/12 text-[var(--warning)]",
      accent: "var(--warning)",
      trend: totals.expenseChangePct,
    },
    {
      label: "Net Profit",
      value: formatMoney(totals.netProfit),
      sub: "Revenue − COGS − expenses",
      icon: PiggyBank,
      tone:
        totals.netProfit >= 0
          ? "bg-[var(--success)]/12 text-[var(--success)]"
          : "bg-[var(--danger)]/12 text-[var(--danger)]",
      accent: totals.netProfit >= 0 ? "var(--success)" : "var(--danger)",
      trend: totals.profitChangePct,
    },
    {
      label: "Customers",
      value: String(totals.customers),
      sub: "In your CRM",
      icon: Users,
      tone: "bg-[var(--purple)]/12 text-[var(--purple)]",
      accent: "var(--purple)",
    },
    {
      label: "Staff / Waiters",
      value: String(totals.staff),
      sub: "Active team members",
      icon: ConciergeBell,
      tone: "bg-[var(--info)]/12 text-[var(--info)]",
      accent: "var(--info)",
    },
    {
      label: "Menu Items",
      value: String(totals.products),
      sub: "Available products",
      icon: Package,
      tone: "bg-[var(--bg-soft)] text-[var(--navy-mid)]",
      accent: "var(--navy-mid)",
    },
    {
      label: "Pending Tasks",
      value: String(totals.pendingTasks),
      sub: "Open kitchen / floor orders",
      icon: ClipboardList,
      tone: "bg-[var(--info)]/12 text-[var(--info)]",
      accent: "var(--info)",
    },
    {
      label: "Today",
      value: formatMoney(totals.todayRevenue),
      sub: `${totals.todayOrders} orders today`,
      icon: TrendingUp,
      tone: "bg-[var(--gold-soft)] text-[var(--gold-dim)]",
      accent: "var(--gold)",
    },
  ];

  const revenueVsExpense = dailySales.map((d) => ({
    label: d.label,
    revenue: d.revenue,
    orders: d.orders,
  }));

  return (
    <div className="space-y-5 animate-fade-up">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {overview.map((card) => {
          const Icon = card.icon;
          return (
            <article
              key={card.label}
              className="ui-card ui-card-accent relative overflow-hidden p-5"
            >
              <div className="flex items-center justify-between pl-2">
                <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${card.tone}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <div className="flex items-center gap-2">
                  {"trend" in card && card.trend != null && <TrendBadge pct={card.trend} />}
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ background: card.accent, boxShadow: `0 0 0 4px ${card.accent}22` }}
                  />
                </div>
              </div>
              <p className="mt-3 pl-2 text-sm font-medium text-[var(--text-muted)]">{card.label}</p>
              <p className="mt-1 pl-2 font-display text-2xl font-bold tabular-nums text-[var(--text)]">
                {card.value}
              </p>
              <p className="mt-2 pl-2 text-xs text-[var(--text-dim)]">{card.sub}</p>
            </article>
          );
        })}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="ui-card p-5 sm:p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--text)]">Weekly performance</h2>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">Daily revenue · last 7 days</p>
            </div>
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--gold)]/15 text-[var(--gold-dim)]">
              <Activity className="h-4 w-4" />
            </span>
          </div>
          <div className="h-56 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenueVsExpense} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: "var(--text-dim)", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "var(--text-dim)", fontSize: 11 }} axisLine={false} tickLine={false} width={48} />
                <Tooltip content={<ChartTooltip />} />
                <Bar dataKey="revenue" name="Revenue" radius={[8, 8, 4, 4]} fill="var(--gold)" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="ui-card p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="font-display text-lg font-bold text-[var(--text)]">Monthly sales trend</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">Revenue · last 30 days</p>
          </div>
          <div className="h-56 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyTrend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="lexRevenue" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#C6A15B" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#C6A15B" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "var(--text-dim)", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  interval="preserveStartEnd"
                  minTickGap={28}
                />
                <YAxis tick={{ fill: "var(--text-dim)", fontSize: 11 }} axisLine={false} tickLine={false} width={48} />
                <Tooltip content={<ChartTooltip />} />
                <Area
                  type="monotone"
                  dataKey="revenue"
                  name="Revenue"
                  stroke="var(--gold)"
                  strokeWidth={2.5}
                  fill="url(#lexRevenue)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="ui-card p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="font-display text-lg font-bold text-[var(--text)]">Category distribution</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">Revenue share · 30 days</p>
          </div>
          {pieData.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--text-dim)]">No category sales yet.</p>
          ) : (
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={88}
                    paddingAngle={3}
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} stroke="transparent" />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number) => formatMoney(value)}
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid var(--border)",
                      background: "var(--bg-elevated)",
                      backdropFilter: "blur(12px)",
                    }}
                  />
                  <Legend
                    verticalAlign="bottom"
                    height={36}
                    formatter={(value: string) => (
                      <span className="text-xs text-[var(--text-muted)]">{value}</span>
                    )}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="ui-card p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="font-display text-lg font-bold text-[var(--text)]">Category performance</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">Top categories by revenue</p>
          </div>
          {categoryPerformance.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--text-dim)]">No category sales yet.</p>
          ) : (
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={categoryPerformance}
                  layout="vertical"
                  margin={{ top: 4, right: 12, left: 4, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" horizontal={false} />
                  <XAxis type="number" tick={{ fill: "var(--text-dim)", fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={88}
                    tick={{ fill: "var(--text-muted)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<ChartTooltip />} />
                  <Bar dataKey="revenue" name="Revenue" radius={[0, 8, 8, 0]}>
                    {categoryPerformance.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <section className="ui-card p-5 sm:p-6">
          <h2 className="font-display text-lg font-bold text-[var(--text)]">Best-selling products</h2>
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
          <h2 className="font-display text-lg font-bold text-[var(--text)]">Recent transactions</h2>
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
                        <p className="font-semibold text-[var(--text)]">{tx.orderNumber}</p>
                        <p className="text-[11px] text-[var(--text-dim)]">
                          {format(new Date(tx.createdAt), "dd MMM · hh:mm a")}
                        </p>
                      </td>
                      <td className="text-[var(--text-muted)]">{tx.customerName}</td>
                      <td>
                        <span className="ui-badge ui-badge-gold">{tx.status}</span>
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
