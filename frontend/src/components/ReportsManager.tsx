"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import {
  ArrowLeft,
  BarChart3,
  ClipboardList,
  Coins,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Plus,
  ReceiptText,
  Settings2,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { formatMoney, statusLabel } from "@/lib/utils";
import { ApiError, apiJson } from "@/lib/api";
import { LoadingBlock } from "@/components/StateBlocks";
import { exportExcel, exportPdf, type ExportColumn, type ExportRow } from "@/lib/exportReport";
import { toast } from "@/components/ToastProvider";
import { AreaTrendChart, BarChart, DonutChart, HBarChart } from "@/components/ReportCharts";

type ReportResponse = {
  view: string;
  report: string;
  from: string;
  to: string;
  restaurant: string;
  capabilities: {
    delivery: boolean;
    cancelled: boolean;
    cashierAttribution: boolean;
    multiBranch: boolean;
    costsRecorded: boolean;
  };
  summary: {
    totalOrders: number;
    completedOrders: number;
    pendingOrders: number;
    cancelledOrders: number;
    refundedOrders: number;
    grossSales: number;
    netSales: number;
    taxEstimate: number;
    averageOrderValue: number;
    cogs: number;
    grossProfit: number;
    netProfit: number;
    foodCostPct: number;
    expenseTotal: number;
    missingCostLines: number;
    discountImpact: number;
    discountNote: string;
  };
  daily: { date: string; orders: number; revenue: number }[];
  hourly: { hour: number; orders: number; revenue: number }[];
  byType: { type: string; label: string; count: number; revenue: number }[];
  byBranch: { name: string; count: number; revenue: number; cogs: number; expenses: number; profit: number }[];
  byCashier: { name: string; role: string; note: string; count: number; revenue: number }[];
  byPayment: { method: string; count: number; revenue: number }[];
  ordersByStatus: { status: string; label: string; count: number; revenue: number }[];
  products: ReportProduct[];
  leastProducts: ReportProduct[];
  categories: { name: string; quantity: number; revenue: number; cost: number; missingCost: boolean }[];
  addons: { name: string; quantity: number; revenue: number }[];
  combos: ReportProduct[];
  expenses: { id: string; category: string; amount: number; note: string | null; incurredAt: string }[];
  recentOrders: {
    id: string;
    orderNumber: string;
    customerName: string;
    tableNumber: number | null;
    status: string;
    orderType: string;
    paymentMethod: string;
    total: number;
    createdAt: string;
    itemCount: number;
    items: { itemName: string; quantity: number; unitPrice: number; subtotal: number }[];
  }[];
  notes: string[];
};

type ReportProduct = {
  name: string;
  category: string;
  quantity: number;
  revenue: number;
  cost: number;
  missingCost: boolean;
  combo: boolean;
};

type ViewKey = "home" | "sales" | "orders" | "menu" | "pnl";
type PeriodMode = "today" | "weekly" | "monthly" | "yearly" | "custom";

const VIEWS: { key: Exclude<ViewKey, "home">; label: string; desc: string; icon: typeof BarChart3; tone: string }[] = [
  { key: "sales", label: "Sales Report", desc: "Revenue, order types, payments & gross vs net.", icon: TrendingUp, tone: "bg-[#fff0dc] text-[#a97850]" },
  { key: "orders", label: "Order Report", desc: "Order counts by status, type & average value.", icon: ClipboardList, tone: "bg-[#fff4c9] text-[#a97820]" },
  { key: "menu", label: "Menu Report", desc: "Best & least sellers, categories, add-ons, combos.", icon: ReceiptText, tone: "bg-[#d9f7eb] text-[#378a77]" },
  { key: "pnl", label: "Profit & Loss", desc: "Gross/net profit, COGS, food cost & expenses.", icon: Coins, tone: "bg-[#f0e5fa] text-[#8050a1]" },
];

const SALES_SUBS = [
  { key: "overview", label: "Overview" },
  { key: "hourly", label: "Hourly" },
  { key: "type", label: "By Order Type" },
  { key: "payment", label: "By Payment" },
  { key: "branch", label: "By Branch" },
  { key: "cashier", label: "By Cashier" },
  { key: "grossnet", label: "Gross vs Net" },
];

const ORDER_SUBS = [
  { key: "all", label: "All Orders" },
  { key: "completed", label: "Completed", status: "COMPLETED" },
  { key: "pending", label: "Pending" },
  { key: "cancelled", label: "Cancelled", status: "CANCELLED" },
  { key: "refunded", label: "Refunded" },
  { key: "dinein", label: "Dine-in", orderType: "DINE_IN" },
  { key: "takeaway", label: "Takeaway", orderType: "TAKE_AWAY" },
  { key: "delivery", label: "Delivery", orderType: "DELIVERY" },
  { key: "aov", label: "Avg Order Value" },
  { key: "bydate", label: "Count by Date" },
];

const MENU_SUBS = [
  { key: "best", label: "Best-Selling" },
  { key: "least", label: "Least-Selling" },
  { key: "product", label: "Product-wise Sales" },
  { key: "category", label: "Category-wise" },
  { key: "qty", label: "Quantity Sold" },
  { key: "revenue", label: "Revenue" },
  { key: "addons", label: "Add-ons" },
  { key: "combos", label: "Combos / Deals" },
];

const PNL_SUBS = [
  { key: "overview", label: "Overview" },
  { key: "cogs", label: "COGS & Food Cost" },
  { key: "expenses", label: "Expenses" },
  { key: "product", label: "Profit by Product" },
  { key: "category", label: "Profit by Category" },
  { key: "branch", label: "Profit by Branch" },
  { key: "discount", label: "Discount Impact" },
];

function subLabel(subs: { key: string; label: string }[], key: string) {
  return subs.find((s) => s.key === key)?.label ?? key;
}

function BarRow({ label, value, max, right, tone = "var(--gold)" }: { label: string; value: number; max: number; right: string; tone?: string }) {
  const pct = max > 0 ? Math.max(2, (value / max) * 100) : 0;
  return (
    <li>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="text-[var(--text-muted)]">{label}</span>
        <span className="font-medium tabular-nums text-[var(--text)]">{right}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-soft)]">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: tone }} />
      </div>
    </li>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4 shadow-[var(--shadow)]">
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone ?? "text-[var(--text)]"}`}>{value}</p>
    </div>
  );
}

function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow)]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-base font-bold text-[var(--text)]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ReportsManager() {
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinBusy, setPinBusy] = useState(false);

  const [view, setView] = useState<ViewKey>("home");
  const [sub, setSub] = useState("overview");
  const [period, setPeriod] = useState<PeriodMode>("weekly");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [data, setData] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isAdmin, setIsAdmin] = useState(false);
  const [pinPanel, setPinPanel] = useState(false);
  const [probing, setProbing] = useState(true);
  const [locking, setLocking] = useState(false);

  const subs =
    view === "sales" ? SALES_SUBS : view === "orders" ? ORDER_SUBS : view === "menu" ? MENU_SUBS : view === "pnl" ? PNL_SUBS : [];

  const load = useCallback(async () => {
    if (!unlocked || view === "home") return;
    setLoading(true);
    setLoadError(null);
    const params = new URLSearchParams();
    params.set("view", view);
    params.set("report", sub);
    if (period === "custom" && from && to) {
      params.set("from", from);
      params.set("to", to);
    } else {
      params.set("preset", period);
    }
    const orderSub = ORDER_SUBS.find((s) => s.key === sub);
    if (view === "orders" && orderSub?.status) params.set("status", orderSub.status);
    if (view === "orders" && orderSub?.orderType) params.set("orderType", orderSub.orderType);
    try {
      const payload = await apiJson<ReportResponse>(`/api/dashboard/reports?${params.toString()}`, {
        cache: "no-store",
      });
      setData(payload);
      setLoadError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        setUnlocked(false);
        setLoadError("Your Reports unlock expired. Re-enter your PIN to continue.");
        return;
      }
      setData(null);
      setLoadError(e instanceof Error ? e.message : "Could not load this report.");
    } finally {
      setLoading(false);
    }
  }, [unlocked, view, sub, period, from, to]);

  useEffect(() => {
    if (!unlocked || view === "home") return;
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load, unlocked, view]);

  useEffect(() => {
    // Restore an existing server-side unlock (8h signed cookie) instead of demanding the PIN again.
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/dashboard/reports/session", { cache: "no-store" });
        if (res.ok) {
          const payload = (await res.json()) as { unlocked?: boolean; isAdmin?: boolean };
          setUnlocked(Boolean(payload.unlocked));
          setIsAdmin(Boolean(payload.isAdmin));
        }
      } catch {
        /* stay locked — the PIN screen will be shown */
      } finally {
        setProbing(false);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  async function submitPin(e: React.FormEvent) {
    e.preventDefault();
    setPinError(null);
    setPinBusy(true);
    try {
      const res = await fetch("/api/dashboard/reports/verify-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPinError(payload.error || "Incorrect PIN");
        return;
      }
      setUnlocked(true);
      setPin("");
      // Detect admin (for PIN-change + expense entry) via the admin-only config route.
      fetch("/api/dashboard/reports/pin", { cache: "no-store" })
        .then((r) => setIsAdmin(r.ok))
        .catch(() => setIsAdmin(false));
    } catch {
      setPinError("Could not verify PIN.");
    } finally {
      setPinBusy(false);
    }
  }

  function openView(key: Exclude<ViewKey, "home">) {
    setView(key);
    setSub(key === "orders" ? "all" : key === "menu" ? "best" : "overview");
    setPeriod(key === "sales" ? "today" : "monthly");
  }

  function goHome() {
    setView("home");
    setData(null);
  }

  // ---- Export ----
  const exportSpec = useMemo(() => (data ? buildExport(view, sub, data) : null), [view, sub, data]);

  function doExcel() {
    if (!data || !exportSpec) return;
    exportExcel({
      filename: `4am-${view}-${sub}-${data.from}-to-${data.to}`,
      sheetName: subLabel(subs, sub),
      columns: exportSpec.columns,
      rows: exportSpec.rows,
      meta: exportSpec.meta,
    });
    toast.success("Excel exported.");
  }

  function doPdf() {
    if (!data || !exportSpec) return;
    exportPdf({
      title: `4am Coffee — ${subLabel(subs, sub)}`,
      subtitle: `${data.restaurant} · ${data.from} to ${data.to}`,
      meta: exportSpec.meta,
      columns: exportSpec.columns,
      rows: exportSpec.rows,
      notes: data.notes,
    });
  }

  async function lockReports() {
    if (locking) return;
    setLocking(true);
    try {
      // Clear the server-side unlock cookie so a refresh can't silently restore access.
      await apiJson("/api/dashboard/reports/session", { method: "DELETE" });
    } catch {
      /* the cookie is already gone or expired — locking locally is still correct */
    } finally {
      setLocking(false);
    }
    setUnlocked(false);
    setPin("");
    setPinError(null);
    setData(null);
    setLoadError(null);
    setView("home");
  }

  if (!unlocked) {
    if (probing) {
      return <LoadingBlock label="Checking Reports access…" />;
    }
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center space-y-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[var(--gold)]/40 bg-[var(--gold)]/10 text-[var(--gold-dim)]">
          <Lock className="h-6 w-6" />
        </div>
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text)]">Enter your PIN</h1>
          <p className="mt-2 text-sm text-[var(--text-muted)]">Reports are protected. Enter your PIN to continue.</p>
        </div>
        <form onSubmit={submitPin} className="w-full space-y-3 text-left">
          <label className="block text-sm">
            <span className="mb-1.5 block text-[var(--text-muted)]">PIN</span>
            <input
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              className="input-theme w-full rounded-xl px-4 py-3 text-sm tracking-[0.3em]"
              placeholder="••••"
              required
            />
          </label>
          {pinError && (
            <p className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2 text-sm text-[var(--danger)]">
              {pinError}
            </p>
          )}
          <button type="submit" disabled={pinBusy || !pin.trim()} className="btn-primary w-full rounded-xl py-3">
            {pinBusy ? "Checking…" : "Unlock Reports"}
          </button>
        </form>
      </div>
    );
  }

  if (view === "home") {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text)]">Reports</h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">Choose a report to view detailed, real figures for your café.</p>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button type="button" onClick={() => setPinPanel(true)} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm">
                <KeyRound className="h-4 w-4" /> PIN Settings
              </button>
            )}
            <button
              type="button"
              onClick={() => void lockReports()}
              disabled={locking}
              className="btn-secondary rounded-xl px-3 py-2 text-sm disabled:opacity-60"
            >
              {locking ? "Locking…" : "Lock"}
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {VIEWS.map((v) => {
            const Icon = v.icon;
            return (
              <button
                key={v.key}
                type="button"
                onClick={() => openView(v.key)}
                className="group flex flex-col items-start rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 text-left shadow-[var(--shadow)] transition hover:-translate-y-0.5 hover:border-[var(--gold)]"
              >
                <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${v.tone}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <p className="mt-4 font-display text-lg font-bold text-[var(--text)]">{v.label}</p>
                <p className="mt-1 text-sm text-[var(--text-muted)]">{v.desc}</p>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-[var(--gold-dim)] transition group-hover:gap-2">
                  Open <ArrowLeft className="h-4 w-4 rotate-180" />
                </span>
              </button>
            );
          })}
        </div>

        {pinPanel && <PinSettingsPanel onClose={() => setPinPanel(false)} />}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button type="button" onClick={goHome} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm">
            <ArrowLeft className="h-4 w-4" /> Reports
          </button>
          <h1 className="font-display text-xl font-bold text-[var(--text)]">{VIEWS.find((v) => v.key === view)?.label}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={!data || loading} onClick={doExcel} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm disabled:opacity-50">
            <FileSpreadsheet className="h-4 w-4" /> Export Excel
          </button>
          <button type="button" disabled={!data || loading} onClick={doPdf} className="btn-primary inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm disabled:opacity-50">
            <BarChart3 className="h-4 w-4" /> Export PDF
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-3 shadow-[var(--shadow)]">
        <div className="flex flex-wrap gap-1 rounded-xl bg-[var(--bg-soft)] p-1 text-xs">
          {(["today", "weekly", "monthly", "yearly", "custom"] as PeriodMode[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`rounded-lg px-3 py-1.5 font-medium capitalize transition ${p === period ? "bg-[var(--gold)] text-white" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
            >
              {p === "custom" ? "Custom" : p === "today" ? "Daily" : p}
            </button>
          ))}
        </div>
        {period === "custom" && (
          <div className="flex items-center gap-2">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input-theme rounded-xl px-3 py-1.5 text-sm" aria-label="From date" />
            <span className="text-xs text-[var(--text-dim)]">→</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input-theme rounded-xl px-3 py-1.5 text-sm" aria-label="To date" />
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {subs.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setSub(s.key)}
            aria-pressed={sub === s.key}
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${sub === s.key ? "bg-[#bd5b13] text-white shadow-sm" : "border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:border-[var(--gold)]"}`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {loading && <p className="py-8 text-center text-sm text-[var(--text-muted)]">Loading report…</p>}
      {loadError && !loading && <p className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-3 text-sm text-[var(--danger)]">{loadError}</p>}

      {!loading && data && (
        <div className="space-y-6">
          {view === "sales" && <SalesView sub={sub} data={data} />}
          {view === "orders" && <OrdersView sub={sub} data={data} />}
          {view === "menu" && <MenuView sub={sub} data={data} />}
          {view === "pnl" && <PnlView sub={sub} data={data} isAdmin={isAdmin} onChanged={() => void load()} />}
        </div>
      )}

      <p className="text-xs text-[var(--text-dim)]">Period: {data ? `${data.from} → ${data.to}` : "—"} · Figures come from saved completed/reported orders only.</p>
    </div>
  );
}

// ---------- Views ----------

function SalesView({ sub, data }: { sub: string; data: ReportResponse }) {
  const s = data.summary;
  if (sub === "hourly") {
    return (
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Revenue (day)" value={formatMoney(s.grossSales)} tone="text-[var(--gold-dim)]" />
          <Stat label="Orders (day)" value={String(s.completedOrders)} />
          <Stat label="Avg Order Value" value={formatMoney(s.averageOrderValue)} tone="text-[var(--info)]" />
        </div>
        <Section title="Hourly Sales">
          <BarChart
            data={data.hourly.map((h) => ({ label: `${h.hour}`, value: h.revenue }))}
            formatValue={(v) => formatMoney(v)}
          />
        </Section>
        <Section title="Hourly Order Volume">
          <AreaTrendChart
            data={data.hourly.map((h) => ({ label: `${h.hour}:00`, value: h.orders }))}
            color="#1d4ed8"
            formatValue={(v) => `${v} orders`}
            xLabelEvery={3}
          />
        </Section>
      </div>
    );
  }
  if (sub === "type") {
    return (
      <div className="space-y-6">
        <Section title="Sales by Order Type">
          <DonutChart
            data={data.byType.map((t) => ({ label: t.label, value: t.revenue }))}
            centerLabel="Revenue"
            centerValue={formatMoney(data.byType.reduce((t, x) => t + x.revenue, 0))}
            formatValue={(v) => formatMoney(v)}
          />
        </Section>
        <Section title="Order Count by Type">
          <BarChart
            data={data.byType.map((t) => ({ label: t.label, value: t.count }))}
            formatValue={(v) => `${v} orders`}
          />
        </Section>
        <Section title="Detail">
          <DataTable columns={["Order Type", "Orders", "Revenue"]} rows={data.byType.map((t) => [t.label, String(t.count), formatMoney(t.revenue)])} />
        </Section>
      </div>
    );
  }
  if (sub === "payment") {
    return (
      <div className="space-y-6">
        <Section title="Sales by Payment Method">
          {data.byPayment.length === 0 ? (
            <Empty />
          ) : (
            <DonutChart
              data={data.byPayment.map((p) => ({ label: p.method.replace(/_/g, " "), value: p.revenue }))}
              centerLabel="Revenue"
              centerValue={formatMoney(data.byPayment.reduce((t, x) => t + x.revenue, 0))}
              formatValue={(v) => formatMoney(v)}
            />
          )}
        </Section>
        <Section title="Detail">
          {data.byPayment.length === 0 ? <Empty /> : <DataTable columns={["Method", "Orders", "Revenue"]} rows={data.byPayment.map((p) => [p.method.replace(/_/g, " "), String(p.count), formatMoney(p.revenue)])} />}
        </Section>
      </div>
    );
  }
  if (sub === "branch") {
    return (
      <div className="space-y-6">
        <Section title="Sales by Branch">
          {!data.capabilities.multiBranch && <InfoNote>{data.restaurant} is the only branch in the current data model.</InfoNote>}
          <BarChart data={data.byBranch.map((b) => ({ label: b.name, value: b.revenue }))} formatValue={(v) => formatMoney(v)} />
        </Section>
        <Section title="Detail">
          <DataTable columns={["Branch", "Orders", "Revenue"]} rows={data.byBranch.map((b) => [b.name, String(b.count), formatMoney(b.revenue)])} />
        </Section>
      </div>
    );
  }
  if (sub === "cashier") {
    return (
      <Section title="Sales by Cashier">
        {!data.capabilities.cashierAttribution && <InfoNote>Orders are not linked to a cashier in the current data model, so per-cashier totals cannot be calculated.</InfoNote>}
        <DataTable columns={["Staff", "Role", "Orders", "Revenue"]} rows={data.byCashier.map((c) => [c.name, c.role, String(c.count), formatMoney(c.revenue)])} />
      </Section>
    );
  }
  if (sub === "grossnet") {
    return (
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Gross Sales" value={formatMoney(s.grossSales)} />
          <Stat label="Net Sales" value={formatMoney(s.netSales)} tone="text-[var(--gold-dim)]" />
          <Stat label="Est. GST (15%)" value={formatMoney(s.taxEstimate)} />
          <Stat label="Discounts" value="Not stored" tone="text-[var(--text-dim)]" />
        </div>
        <Section title="Gross vs Net Comparison">
          <BarChart
            data={[
              { label: "Gross Sales", value: s.grossSales, color: "#a8823b" },
              { label: "Net Sales", value: s.netSales, color: "#15803d" },
              { label: "Est. GST", value: s.taxEstimate, color: "#1d4ed8" },
            ]}
            formatValue={(v) => formatMoney(v)}
            height={200}
          />
        </Section>
      </div>
    );
  }
  // overview
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Gross Sales" value={formatMoney(s.grossSales)} />
        <Stat label="Net Sales" value={formatMoney(s.netSales)} tone="text-[var(--gold-dim)]" />
        <Stat label="Orders (sold)" value={String(s.completedOrders)} />
        <Stat label="Avg Order Value" value={formatMoney(s.averageOrderValue)} tone="text-[var(--info)]" />
      </div>
      <Section title="Revenue trend by day">
        {data.daily.length === 0 ? <Empty /> : (
          <AreaTrendChart
            data={data.daily.slice(-31).map((d) => ({ label: format(new Date(d.date + "T00:00:00"), "d MMM"), value: d.revenue }))}
            formatValue={(v) => formatMoney(v)}
            xLabelEvery={Math.max(1, Math.ceil(data.daily.slice(-31).length / 8))}
          />
        )}
      </Section>
      <Section title="Daily revenue & order volume">
        {data.daily.length === 0 ? <Empty /> : (
          <div className="space-y-6">
            <BarChart data={data.daily.slice(-14).map((d) => ({ label: format(new Date(d.date + "T00:00:00"), "d MMM"), value: d.revenue }))} formatValue={(v) => formatMoney(v)} />
            <AreaTrendChart data={data.daily.slice(-31).map((d) => ({ label: format(new Date(d.date + "T00:00:00"), "d MMM"), value: d.orders }))} color="#c2660a" formatValue={(v) => `${v} orders`} xLabelEvery={Math.max(1, Math.ceil(data.daily.slice(-31).length / 8))} />
          </div>
        )}
      </Section>
      <Section title="Sales by day (detail)">
        {data.daily.length === 0 ? <Empty /> : (
          <ul className="space-y-3">
            {data.daily.slice(-31).map((d) => (
              <BarRow key={d.date} label={format(new Date(d.date + "T00:00:00"), "d MMM")} value={d.revenue} max={Math.max(1, ...data.daily.map((x) => x.revenue))} right={`${formatMoney(d.revenue)} · ${d.orders} orders`} />
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

function OrdersView({ sub, data }: { sub: string; data: ReportResponse }) {
  const s = data.summary;
  if (sub === "aov") {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total Orders" value={String(s.totalOrders)} />
        <Stat label="Sold Orders" value={String(s.completedOrders)} />
        <Stat label="Avg Order Value" value={formatMoney(s.averageOrderValue)} tone="text-[var(--gold-dim)]" />
        <Stat label="Revenue (sold)" value={formatMoney(s.netSales)} tone="text-[var(--success)]" />
      </div>
    );
  }
  if (sub === "bydate") {
    return (
      <div className="space-y-6">
        <Section title="Order Count by Date">
          <BarChart
            data={data.daily.slice(-31).map((d) => ({ label: format(new Date(d.date + "T00:00:00"), "d MMM"), value: d.orders, color: "#1d4ed8" }))}
            formatValue={(v) => `${v}`}
          />
        </Section>
        <Section title="Daily order volume trend">
          <AreaTrendChart
            data={data.daily.slice(-31).map((d) => ({ label: format(new Date(d.date + "T00:00:00"), "d MMM"), value: d.orders }))}
            color="#15803d"
            formatValue={(v) => `${v} orders`}
            xLabelEvery={Math.max(1, Math.ceil(data.daily.slice(-31).length / 8))}
          />
        </Section>
        <Section title="Detail">
          <ul className="space-y-3">
            {data.daily.slice(-31).map((d) => (
              <BarRow key={d.date} label={format(new Date(d.date + "T00:00:00"), "d MMM")} value={d.orders} max={Math.max(1, ...data.daily.map((x) => x.orders))} right={`${d.orders} orders`} tone="var(--info)" />
            ))}
          </ul>
        </Section>
      </div>
    );
  }
  if (sub === "all") {
    return (
      <div className="space-y-6">
        <Section title="Orders by status">
          <DonutChart
            data={data.ordersByStatus.filter((r) => r.count > 0).map((r) => ({ label: r.label, value: r.count }))}
            centerLabel="Orders"
            centerValue={String(data.summary.totalOrders)}
            formatValue={(v) => `${v}`}
          />
        </Section>
        <Section title="Status breakdown (detail)">
          <DataTable columns={["Status", "Count", "Revenue"]} rows={data.ordersByStatus.map((r) => [r.label, String(r.count), formatMoney(r.revenue)])} />
        </Section>
        <OrdersTable orders={data.recentOrders} />
      </div>
    );
  }
  // status/type filtered lists
  let list = data.recentOrders;
  if (sub === "completed") list = list.filter((o) => o.status === "COMPLETED" || o.status === "REPORTED");
  if (sub === "pending") list = list.filter((o) => o.status !== "COMPLETED" && o.status !== "REPORTED" && o.status !== "CANCELLED");
  if (sub === "cancelled") list = list.filter((o) => o.status === "CANCELLED");
  if (sub === "refunded") list = list.filter((o) => o.status === "REFUNDED");
  if (sub === "dinein") list = list.filter((o) => o.orderType === "DINE_IN");
  if (sub === "takeaway") list = list.filter((o) => o.orderType === "TAKE_AWAY");
  if (sub === "delivery") list = list.filter((o) => o.orderType === "DELIVERY");
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Matching Orders" value={String(list.length)} />
        <Stat label="Total Value" value={formatMoney(list.reduce((t, o) => t + o.total, 0))} tone="text-[var(--gold-dim)]" />
        <Stat label="Total Items" value={String(list.reduce((t, o) => t + o.itemCount, 0))} />
      </div>
      {list.length > 1 && (
        <Section title="Orders by date">
          <BarChart
            data={aggregateOrdersByDate(list).map((d) => ({ label: d.label, value: d.count, color: "#7e22ce" }))}
            formatValue={(v) => `${v}`}
          />
        </Section>
      )}
      <OrdersTable orders={list} />
    </div>
  );
}

function MenuView({ sub, data }: { sub: string; data: ReportResponse }) {
  const products = sub === "least" ? data.leastProducts : data.products;
  if (sub === "category") {
    const max = Math.max(1, ...data.categories.map((c) => c.revenue));
    return (
      <div className="space-y-6">
        <Section title="Category revenue share">
          <DonutChart
            data={data.categories.map((c) => ({ label: c.name, value: c.revenue }))}
            centerLabel="Revenue"
            centerValue={formatMoney(data.categories.reduce((t, c) => t + c.revenue, 0))}
            formatValue={(v) => formatMoney(v)}
          />
        </Section>
        <Section title="Category-wise Sales">
          {data.categories.length === 0 ? <Empty /> : (
            <HBarChart data={data.categories.map((c) => ({ label: `${c.name} · ${c.quantity} sold`, value: c.revenue }))} formatValue={(v) => formatMoney(v)} max={max} />
          )}
        </Section>
        <Section title="Category quantity sold">
          {data.categories.length === 0 ? <Empty /> : (
            <BarChart data={data.categories.map((c) => ({ label: c.name, value: c.quantity }))} formatValue={(v) => `${v}`} />
          )}
        </Section>
        <Section title="Detail">
          <DataTable columns={["Category", "Qty Sold", "Revenue"]} rows={data.categories.map((c) => [c.name, String(c.quantity), formatMoney(c.revenue)])} />
        </Section>
      </div>
    );
  }
  if (sub === "addons") {
    return (
      <div className="space-y-6">
        <Section title="Modifier & Add-on Sales">
          {data.addons.length === 0 ? <Empty text="No add-ons were recorded in this period." /> : (
            <HBarChart data={data.addons.map((a) => ({ label: a.name, value: a.revenue, color: "#0e7490" }))} formatValue={(v) => formatMoney(v)} />
          )}
        </Section>
        <Section title="Detail">
          {data.addons.length === 0 ? <Empty text="No add-ons were recorded in this period." /> : <DataTable columns={["Add-on", "Qty", "Revenue"]} rows={data.addons.map((a) => [a.name, String(a.quantity), formatMoney(a.revenue)])} />}
        </Section>
      </div>
    );
  }
  if (sub === "combos") {
    return (
      <Section title="Combo / Deal Sales">
        {data.combos.length === 0 ? <Empty text="No combo or deal items were sold in this period." /> : <DataTable columns={["Combo", "Category", "Qty", "Revenue"]} rows={data.combos.map((p) => [p.name, p.category, String(p.quantity), formatMoney(p.revenue)])} />}
      </Section>
    );
  }
  // best / least / product / qty / revenue all use the products table
  return (
    <div className="space-y-6">
      <Section title={subLabel(MENU_SUBS, sub)}>
        {products.length === 0 ? <Empty text="No menu sales in this period." /> : (
          <HBarChart
            data={products.slice(0, 12).map((p) => ({
              label: p.name,
              value: sub === "qty" || sub === "least" ? p.quantity : sub === "revenue" ? p.revenue : p.quantity,
            }))}
            formatValue={(v) => (sub === "revenue" ? formatMoney(v) : `${v}`)}
          />
        )}
      </Section>
      <Section title="Detail">
        {products.length === 0 ? <Empty text="No menu sales in this period." /> : (
          <DataTable
            columns={["Item", "Category", "Qty Sold", "Revenue"]}
            rows={products.map((p) => [p.name, p.category, String(p.quantity), formatMoney(p.revenue)])}
            rank
          />
        )}
      </Section>
    </div>
  );
}

function PnlView({ sub, data, isAdmin, onChanged }: { sub: string; data: ReportResponse; isAdmin: boolean; onChanged: () => void }) {
  const s = data.summary;
  if (sub === "expenses") return <ExpensesPanel data={data} isAdmin={isAdmin} onChanged={onChanged} />;
  if (sub === "cogs") {
    return (
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Stat label="COGS" value={formatMoney(s.cogs)} />
          <Stat label="Food Cost %" value={`${s.foodCostPct.toFixed(1)}%`} tone="text-[var(--gold-dim)]" />
          <Stat label="Gross Profit" value={formatMoney(s.grossProfit)} tone="text-[var(--success)]" />
        </div>
        {s.missingCostLines > 0 && <InfoNote>{s.missingCostLines} sold lines have no recorded product cost, so COGS and profit are understated. Add costs in Menu → Edit Product.</InfoNote>}
      </div>
    );
  }
  if (sub === "product") {
    return (
      <div className="space-y-6">
        <Section title="Revenue by product (top 12)">
          {data.products.length === 0 ? <Empty /> : (
            <HBarChart data={data.products.slice(0, 12).map((p) => ({ label: p.name, value: p.revenue }))} formatValue={(v) => formatMoney(v)} />
          )}
        </Section>
        <Section title="Profit by Product">
          {s.missingCostLines > 0 && <InfoNote className="mb-3">Profit is only accurate where product cost is recorded; missing-cost rows show profit as “—”.</InfoNote>}
          <DataTable columns={["Item", "Revenue", "Cost", "Profit"]} rows={data.products.map((p) => [p.name, formatMoney(p.revenue), p.missingCost ? "—" : formatMoney(p.cost), p.missingCost ? "—" : formatMoney(p.revenue - p.cost)])} />
        </Section>
      </div>
    );
  }
  if (sub === "category") {
    return (
      <div className="space-y-6">
        <Section title="Category revenue vs cost">
          {data.categories.length === 0 ? <Empty /> : (
            <BarChart data={data.categories.map((c) => ({ label: c.name, value: c.revenue, color: "#15803d" }))} formatValue={(v) => formatMoney(v)} />
          )}
        </Section>
        <Section title="Profit by Category">
          <DataTable columns={["Category", "Revenue", "Cost", "Profit"]} rows={data.categories.map((c) => [c.name, formatMoney(c.revenue), c.missingCost ? "—" : formatMoney(c.cost), c.missingCost ? "—" : formatMoney(c.revenue - c.cost)])} />
        </Section>
      </div>
    );
  }
  if (sub === "branch") {
    return (
      <Section title="Profit by Branch">
        <DataTable columns={["Branch", "Revenue", "COGS", "Expenses", "Net Profit"]} rows={data.byBranch.map((b) => [b.name, formatMoney(b.revenue), formatMoney(b.cogs), formatMoney(b.expenses), formatMoney(b.profit)])} />
      </Section>
    );
  }
  if (sub === "discount") {
    return (
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Stat label="Gross Sales" value={formatMoney(s.grossSales)} />
          <Stat label="Discount Impact" value="Not calculable" tone="text-[var(--text-dim)]" />
        </div>
        <InfoNote>{s.discountNote}</InfoNote>
      </div>
    );
  }
  // overview
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Net Sales" value={formatMoney(s.netSales)} />
        <Stat label="COGS" value={formatMoney(s.cogs)} tone="text-[var(--danger)]" />
        <Stat label="Gross Profit" value={formatMoney(s.grossProfit)} tone="text-[var(--success)]" />
        <Stat label="Net Profit" value={formatMoney(s.netProfit)} tone={s.netProfit < 0 ? "text-[var(--danger)]" : "text-[var(--success)]"} />
      </div>
      {!data.capabilities.costsRecorded && (
        <InfoNote>Some sold products have no cost recorded ({s.missingCostLines} lines). Net profit is therefore a partial estimate, not a complete figure.</InfoNote>
      )}
      <Section title="Sales vs COGS vs Gross Profit">
        <BarChart
          data={[
            { label: "Net Sales", value: Math.max(0, s.netSales), color: "#a8823b" },
            { label: "COGS", value: Math.max(0, s.cogs), color: "#d1342e" },
            { label: "Gross Profit", value: Math.max(0, s.grossProfit), color: "#15803d" },
            { label: "Expenses", value: Math.max(0, s.expenseTotal), color: "#c2660a" },
            { label: "Net Profit", value: Math.max(0, s.netProfit), color: "#1d4ed8" },
          ]}
          formatValue={(v) => formatMoney(v)}
          height={220}
        />
      </Section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="Profit composition">
          <DonutChart
            data={[
              { label: "COGS", value: Math.max(0, s.cogs), color: "#d1342e" },
              { label: "Expenses", value: Math.max(0, s.expenseTotal), color: "#c2660a" },
              { label: "Gross Profit", value: Math.max(0, s.grossProfit), color: "#15803d" },
            ].filter((x) => x.value > 0)}
            centerLabel="Net Sales"
            centerValue={formatMoney(s.netSales)}
            formatValue={(v) => formatMoney(v)}
            size={170}
            thickness={22}
          />
        </Section>
        <Section title="Food cost percentage">
          <div className="flex flex-col items-center gap-4 py-2">
            <FoodCostGauge pct={s.foodCostPct} />
            <p className="text-center text-xs text-[var(--text-muted)]">
              COGS {formatMoney(s.cogs)} ÷ Net Sales {formatMoney(s.netSales)}
            </p>
          </div>
        </Section>
      </div>
    </div>
  );
}

/** Semi-circular gauge for food-cost percentage with a healthy target band. */
function FoodCostGauge({ pct }: { pct: number }) {
  const safe = Math.max(0, Math.min(100, pct));
  const tone = safe <= 30 ? "#15803d" : safe <= 40 ? "#c2660a" : "#d1342e";
  return (
    <div className="relative" style={{ width: 200, height: 110 }}>
      <svg viewBox="0 0 200 110" className="w-full">
        <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="var(--bg-soft)" strokeWidth="16" strokeLinecap="round" />
        <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke={tone} strokeWidth="16" strokeLinecap="round"
          strokeDasharray={`${(safe / 100) * 251.3} 400`} />
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <span className="font-display text-3xl font-bold tabular-nums" style={{ color: tone }}>{safe.toFixed(1)}%</span>
        <p className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Food cost</p>
      </div>
    </div>
  );
}

function ExpensesPanel({ data, isAdmin, onChanged }: { data: ReportResponse; isAdmin: boolean; onChanged: () => void }) {
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const value = Number(amount);
    if (!category.trim() || !Number.isFinite(value) || value <= 0) {
      toast.error("Enter a category and a positive amount.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/dashboard/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: category.trim(), amount: value, note: note.trim() || null }),
      });
      if (!res.ok) {
        const p = await res.json().catch(() => ({}));
        toast.error(p.error || "Could not add expense.");
        return;
      }
      setCategory("");
      setAmount("");
      setNote("");
      toast.success("Expense added.");
      onChanged();
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setDeletingId(id);
    try {
      const res = await fetch(`/api/dashboard/expenses?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (res.ok) {
        toast.success("Expense removed.");
        onChanged();
      } else {
        toast.error("Could not remove expense.");
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Stat label="Total Expenses" value={formatMoney(data.summary.expenseTotal)} tone="text-[var(--danger)]" />
        <Stat label="Net Profit (after expenses)" value={formatMoney(data.summary.netProfit)} tone="text-[var(--success)]" />
        <Stat label="Expense Records" value={String(data.expenses.length)} />
      </div>

      {isAdmin ? (
        <Section title="Add Expense">
          <form onSubmit={add} className="grid gap-3 sm:grid-cols-[1fr_1fr_2fr_auto]">
            <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" className="input-theme rounded-xl px-3 py-2 text-sm" />
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="Amount" className="input-theme rounded-xl px-3 py-2 text-sm" />
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" className="input-theme rounded-xl px-3 py-2 text-sm" />
            <button type="submit" disabled={busy} className="btn-primary inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm disabled:opacity-60">
              <Plus className="h-4 w-4" /> Add
            </button>
          </form>
        </Section>
      ) : (
        <InfoNote>Only administrators can add or remove expenses. Sign in as admin to record operating costs for net profit.</InfoNote>
      )}

      <Section title="Expenses in period">
        {data.expenses.length === 0 ? <Empty text="No expenses recorded for this period." /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-[var(--text-dim)]">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">Category</th>
                  <th className="px-3 py-2 font-medium">Note</th>
                  <th className="px-3 py-2 text-right font-medium">Amount</th>
                  {isAdmin && <th className="px-3 py-2" />}
                </tr>
              </thead>
              <tbody>
                {data.expenses.map((e) => (
                  <tr key={e.id} className="border-t border-[var(--border)]">
                    <td className="px-3 py-2.5 text-[var(--text-muted)]">{format(new Date(e.incurredAt), "d MMM yyyy")}</td>
                    <td className="px-3 py-2.5 font-medium text-[var(--text)]">{e.category}</td>
                    <td className="px-3 py-2.5 text-[var(--text-muted)]">{e.note ?? "—"}</td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--danger)]">{formatMoney(e.amount)}</td>
                    {isAdmin && (
                      <td className="px-3 py-2.5 text-right">
                        <button type="button" disabled={deletingId === e.id} onClick={() => remove(e.id)} aria-label={`Delete ${e.category} expense`} className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--danger)]/30 text-[var(--danger)] transition hover:bg-[var(--danger)]/10 disabled:opacity-50">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}

function PinSettingsPanel({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState<{ configured: boolean; source: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetch("/api/dashboard/reports/pin", { cache: "no-store" })
        .then(async (r) => {
          if (!r.ok) {
            setError(r.status === 401 ? "Your session expired — sign in again to change the PIN." : "Only an admin can view PIN settings.");
            return;
          }
          setStatus(await r.json());
        })
        .catch(() => setError("Could not read the PIN configuration."));
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (next !== confirm) {
      setError("New PIN and confirmation do not match.");
      return;
    }
    if (!/^\d{4,8}$/.test(next)) {
      setError("New PIN must be 4–8 digits.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/dashboard/reports/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPin: current, newPin: next }),
      });
      const p = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(p.error || "Could not change the PIN.");
        return;
      }
      toast.success("Reports PIN updated.");
      onClose();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center gap-2">
          <Settings2 className="h-5 w-5 text-[var(--gold-dim)]" />
          <h2 className="font-display text-lg font-bold text-[var(--text)]">Reports PIN</h2>
        </div>
        <p className="mb-4 text-sm text-[var(--text-muted)]">
          {error
            ? error
            : status
              ? status.source === "database"
                ? "A PIN is stored in this restaurant's profile. Changing it here takes effect immediately."
                : status.configured
                  ? "No PIN is stored for this restaurant yet, so the server-configured PIN is in use. Setting one here stores it in your restaurant profile and takes precedence."
                  : "No PIN is set yet. Set one to protect Reports."
              : "Loading configuration…"}
        </p>
        <form onSubmit={save} className="space-y-3">
          <input type="password" inputMode="numeric" autoComplete="current-password" aria-label="Current PIN" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="Current PIN" className="input-theme w-full rounded-xl px-3 py-2 text-sm" />
          <input type="password" inputMode="numeric" autoComplete="new-password" aria-label="New PIN" value={next} onChange={(e) => setNext(e.target.value)} placeholder="New PIN (4–8 digits)" className="input-theme w-full rounded-xl px-3 py-2 text-sm" />
          <input type="password" inputMode="numeric" autoComplete="new-password" aria-label="Confirm new PIN" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Confirm new PIN" className="input-theme w-full rounded-xl px-3 py-2 text-sm" />
          {error && <p className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2 text-sm text-[var(--danger)]">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn-secondary rounded-xl px-4 py-2 text-sm">Cancel</button>
            <button type="submit" disabled={busy} className="btn-primary rounded-xl px-4 py-2 text-sm disabled:opacity-60">{busy ? "Saving…" : "Save PIN"}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ---------- Shared presentational bits ----------

function OrdersTable({ orders }: { orders: ReportResponse["recentOrders"] }) {
  if (orders.length === 0) return <Empty text="No orders match this view." />;
  return (
    <Section title={`Orders (${orders.length})`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-[var(--text-dim)]">
            <tr>
              <th className="px-3 py-2 font-medium">Order</th>
              <th className="px-3 py-2 font-medium">Customer</th>
              <th className="px-3 py-2 font-medium">Table</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Items</th>
              <th className="px-3 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {orders.slice(0, 200).map((o) => (
              <tr key={o.id} className="border-t border-[var(--border)]">
                <td className="px-3 py-2.5 font-display font-bold text-[#94613b]">#{o.orderNumber}</td>
                <td className="px-3 py-2.5 text-[var(--text)]">{o.customerName}</td>
                <td className="px-3 py-2.5 text-[var(--text-muted)]">{o.tableNumber == null ? "—" : o.tableNumber}</td>
                <td className="px-3 py-2.5 text-[var(--text-muted)]">{statusLabel(o.status)}</td>
                <td className="px-3 py-2.5 text-[var(--text-muted)]">{o.itemCount}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--text)]">{formatMoney(o.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function DataTable({ columns, rows, rank }: { columns: string[]; rows: string[][]; rank?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-[var(--text-dim)]">
          <tr>{columns.map((c, i) => <th key={c + i} className={`px-3 py-2 font-medium ${i === columns.length - 1 ? "text-right" : ""}`}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className="border-t border-[var(--border)]">
              {row.map((cell, ci) => {
                const isLast = ci === row.length - 1;
                const align = isLast ? "text-right font-semibold tabular-nums text-[var(--text)]" : "text-[var(--text)]";
                return (
                  <td key={ci} className={`px-3 py-2.5 ${ci === 0 && rank ? "font-medium" : ""} ${align}`}>
                    {ci === 0 && rank ? <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--gold)]/15 text-[10px] font-bold text-[var(--gold-dim)]">{ri + 1}</span> : null}
                    {cell}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Empty({ text = "No data for this period." }: { text?: string }) {
  return <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-8 text-center text-sm text-[var(--text-muted)]">{text}</p>;
}

/** Group a filtered order list by business date for charting. */
function aggregateOrdersByDate(orders: ReportResponse["recentOrders"]): { label: string; count: number }[] {
  const map = new Map<string, number>();
  for (const o of orders) {
    const key = format(new Date(o.createdAt), "yyyy-MM-dd");
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([key, count]) => ({ label: format(new Date(key + "T00:00:00"), "d MMM"), count }));
}

function InfoNote({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <p className={`rounded-xl border border-[var(--gold)]/30 bg-[var(--gold)]/10 px-4 py-3 text-sm text-[var(--text-muted)] ${className}`}>{children}</p>;
}

// ---------- Export builder ----------

function buildExport(view: ViewKey, sub: string, data: ReportResponse): { columns: ExportColumn[]; rows: ExportRow[]; meta: { label: string; value: string }[] } | null {
  const s = data.summary;
  const meta = [
    { label: "Branch", value: data.restaurant },
    { label: "Period", value: `${data.from} → ${data.to}` },
  ];
  const col = (key: string, label: string): ExportColumn => ({ key, label });

  if (view === "sales") {
    if (sub === "hourly") return { meta, columns: [col("hour", "Hour"), col("orders", "Orders"), col("revenue", "Revenue")], rows: data.hourly.map((h) => ({ hour: `${h.hour}:00`, orders: h.orders, revenue: h.revenue })) };
    if (sub === "type") return { meta, columns: [col("type", "Order Type"), col("count", "Orders"), col("revenue", "Revenue")], rows: data.byType.map((t) => ({ type: t.label, count: t.count, revenue: t.revenue })) };
    if (sub === "payment") return { meta, columns: [col("method", "Method"), col("count", "Orders"), col("revenue", "Revenue")], rows: data.byPayment.map((p) => ({ method: p.method, count: p.count, revenue: p.revenue })) };
    if (sub === "branch") return { meta, columns: [col("name", "Branch"), col("count", "Orders"), col("revenue", "Revenue")], rows: data.byBranch.map((b) => ({ name: b.name, count: b.count, revenue: b.revenue })) };
    if (sub === "cashier") return { meta, columns: [col("name", "Staff"), col("role", "Role"), col("count", "Orders"), col("revenue", "Revenue")], rows: data.byCashier.map((c) => ({ name: c.name, role: c.role, count: c.count, revenue: c.revenue })) };
    if (sub === "grossnet") return { meta, columns: [col("metric", "Metric"), col("value", "Amount")], rows: [{ metric: "Gross Sales", value: s.grossSales }, { metric: "Net Sales", value: s.netSales }, { metric: "Est. GST", value: s.taxEstimate }] };
    return { meta, columns: [col("date", "Date"), col("orders", "Orders"), col("revenue", "Revenue")], rows: data.daily.map((d) => ({ date: d.date, orders: d.orders, revenue: d.revenue })) };
  }

  if (view === "orders") {
    if (sub === "bydate") return { meta, columns: [col("date", "Date"), col("orders", "Order Count")], rows: data.daily.map((d) => ({ date: d.date, orders: d.orders })) };
    if (sub === "aov") return { meta, columns: [col("metric", "Metric"), col("value", "Value")], rows: [{ metric: "Total Orders", value: s.totalOrders }, { metric: "Sold Orders", value: s.completedOrders }, { metric: "Avg Order Value", value: s.averageOrderValue }, { metric: "Revenue", value: s.netSales }] };
    let list = data.recentOrders;
    if (sub === "completed") list = list.filter((o) => o.status === "COMPLETED" || o.status === "REPORTED");
    if (sub === "pending") list = list.filter((o) => o.status !== "COMPLETED" && o.status !== "REPORTED" && o.status !== "CANCELLED");
    if (sub === "cancelled") list = list.filter((o) => o.status === "CANCELLED");
    if (sub === "refunded") list = list.filter((o) => o.status === "REFUNDED");
    if (sub === "dinein") list = list.filter((o) => o.orderType === "DINE_IN");
    if (sub === "takeaway") list = list.filter((o) => o.orderType === "TAKE_AWAY");
    if (sub === "delivery") list = list.filter((o) => o.orderType === "DELIVERY");
    // Order-level exports always carry the full Order / Customer / Table / Status / Items / Total columns.
    return {
      meta: [...meta, { label: "Orders in view", value: String(list.length) }],
      columns: [
        col("order", "Order"),
        col("customer", "Customer"),
        col("table", "Table"),
        col("status", "Status"),
        col("items", "Items"),
        col("total", "Total"),
      ],
      rows: list.map((o) => ({
        order: `#${o.orderNumber}`,
        customer: o.customerName,
        table: o.tableNumber == null ? "—" : `T${String(o.tableNumber).padStart(2, "0")}`,
        status: statusLabel(o.status),
        items: o.itemCount,
        total: o.total,
      })),
    };
  }

  if (view === "menu") {
    if (sub === "category") return { meta, columns: [col("name", "Category"), col("quantity", "Qty Sold"), col("revenue", "Revenue")], rows: data.categories.map((c) => ({ name: c.name, quantity: c.quantity, revenue: c.revenue })) };
    if (sub === "addons") return { meta, columns: [col("name", "Add-on"), col("quantity", "Qty"), col("revenue", "Revenue")], rows: data.addons.map((a) => ({ name: a.name, quantity: a.quantity, revenue: a.revenue })) };
    if (sub === "combos") return { meta, columns: [col("name", "Combo"), col("category", "Category"), col("quantity", "Qty"), col("revenue", "Revenue")], rows: data.combos.map((p) => ({ name: p.name, category: p.category, quantity: p.quantity, revenue: p.revenue })) };
    const products = sub === "least" ? data.leastProducts : data.products;
    return { meta, columns: [col("name", "Item"), col("category", "Category"), col("quantity", "Qty Sold"), col("revenue", "Revenue")], rows: products.map((p) => ({ name: p.name, category: p.category, quantity: p.quantity, revenue: p.revenue })) };
  }

  if (view === "pnl") {
    if (sub === "expenses") return { meta, columns: [col("date", "Date"), col("category", "Category"), col("note", "Note"), col("amount", "Amount")], rows: data.expenses.map((e) => ({ date: format(new Date(e.incurredAt), "yyyy-MM-dd"), category: e.category, note: e.note ?? "", amount: e.amount })) };
    if (sub === "cogs") return { meta, columns: [col("metric", "Metric"), col("value", "Value")], rows: [{ metric: "COGS", value: s.cogs }, { metric: "Food Cost %", value: s.foodCostPct }, { metric: "Gross Profit", value: s.grossProfit }] };
    if (sub === "product") return { meta, columns: [col("name", "Item"), col("revenue", "Revenue"), col("cost", "Cost"), col("profit", "Profit")], rows: data.products.map((p) => ({ name: p.name, revenue: p.revenue, cost: p.missingCost ? "n/a" : p.cost, profit: p.missingCost ? "n/a" : Math.round((p.revenue - p.cost) * 100) / 100 })) };
    if (sub === "category") return { meta, columns: [col("name", "Category"), col("revenue", "Revenue"), col("cost", "Cost"), col("profit", "Profit")], rows: data.categories.map((c) => ({ name: c.name, revenue: c.revenue, cost: c.missingCost ? "n/a" : c.cost, profit: c.missingCost ? "n/a" : Math.round((c.revenue - c.cost) * 100) / 100 })) };
    if (sub === "branch") return { meta, columns: [col("name", "Branch"), col("revenue", "Revenue"), col("cogs", "COGS"), col("expenses", "Expenses"), col("profit", "Net Profit")], rows: data.byBranch.map((b) => ({ name: b.name, revenue: b.revenue, cogs: b.cogs, expenses: b.expenses, profit: b.profit })) };
    if (sub === "discount") return { meta, columns: [col("metric", "Metric"), col("value", "Value")], rows: [{ metric: "Gross Sales", value: s.grossSales }, { metric: "Discount Impact", value: s.discountNote }] };
    return { meta, columns: [col("metric", "Metric"), col("value", "Value")], rows: [{ metric: "Net Sales", value: s.netSales }, { metric: "COGS", value: s.cogs }, { metric: "Gross Profit", value: s.grossProfit }, { metric: "Expenses", value: s.expenseTotal }, { metric: "Net Profit", value: s.netProfit }] };
  }

  return null;
}
