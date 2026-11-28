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
  X,
} from "lucide-react";
import { formatMoney } from "@/lib/utils";
import { ApiError, apiJson } from "@/lib/api";
import { LoadingBlock } from "@/components/StateBlocks";
import { exportPdf, exportWorkbook } from "@/lib/exportReport";
import { buildReportExport, filterOrdersForSub } from "@/lib/reportExport";
import {
  BUSINESS_TZ_OFFSET_MINUTES,
  MAX_RANGE_DAYS,
  rangeDays,
  type ReportPayload,
} from "@/lib/reportEngine";
import { toast } from "@/components/ToastProvider";
import { AreaTrendChart, BarChart, DonutChart, HBarChart } from "@/components/ReportCharts";

/** The API returns the report engine payload verbatim. */
type ReportResponse = ReportPayload;

type ViewKey = "home" | "sales" | "orders" | "menu" | "pnl";
type PeriodMode = "daily" | "weekly" | "monthly" | "yearly" | "custom";

const PERIODS: { key: PeriodMode; label: string }[] = [
  { key: "daily", label: "Daily" },
  { key: "weekly", label: "Weekly" },
  { key: "monthly", label: "Monthly" },
  { key: "yearly", label: "Yearly" },
  { key: "custom", label: "Custom" },
];

const VIEWS: { key: Exclude<ViewKey, "home">; label: string; desc: string; icon: typeof BarChart3; tone: string }[] = [
  { key: "sales", label: "Sales Report", desc: "Revenue, order types, payments & gross vs net.", icon: TrendingUp, tone: "bg-[var(--gold)]/15 text-[var(--gold-bright)]" },
  { key: "orders", label: "Order Report", desc: "Order counts by status, type & average value.", icon: ClipboardList, tone: "bg-[var(--champagne)]/15 text-[var(--champagne)]" },
  { key: "menu", label: "Menu Report", desc: "Best & least sellers, categories, add-ons, combos.", icon: ReceiptText, tone: "bg-[var(--success)]/15 text-[var(--success)]" },
  { key: "pnl", label: "Profit & Loss", desc: "Gross/net profit, COGS, food cost & expenses.", icon: Coins, tone: "bg-[var(--gold-dim)]/20 text-[var(--gold-dim)]" },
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
  { key: "completed", label: "Completed" },
  { key: "pending", label: "Pending" },
  { key: "cancelled", label: "Cancelled" },
  { key: "refunded", label: "Refunded" },
  { key: "dinein", label: "Dine-in" },
  { key: "takeaway", label: "Takeaway" },
  { key: "delivery", label: "Delivery" },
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

/* ------------------------------------------------------------------ */
/* Display helpers (business calendar, PKT = UTC+05:00)                */
/* ------------------------------------------------------------------ */

const TZ_MS = BUSINESS_TZ_OFFSET_MINUTES * 60_000;

/** Shift an instant into business time for display. */
function biz(iso: string | Date) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Date(d.getTime() + TZ_MS);
}

function bizDayLabel(dateKey: string) {
  return format(new Date(`${dateKey}T12:00:00Z`), "d MMM");
}

function bizStamp(iso: string) {
  return format(biz(iso), "d MMM yyyy · HH:mm");
}

/* ------------------------------------------------------------------ */
/* Small presentational pieces                                          */
/* ------------------------------------------------------------------ */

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

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4 shadow-[var(--shadow)]">
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone ?? "text-[var(--text)]"}`}>{value}</p>
      {hint && <p className="mt-1 text-[11px] text-[var(--text-dim)]">{hint}</p>}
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

function Empty({ text = "No data for this period." }: { text?: string }) {
  return <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-8 text-center text-sm text-[var(--text-muted)]">{text}</p>;
}

function InfoNote({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <p className={`rounded-xl border border-[var(--gold)]/30 bg-[var(--gold)]/10 px-4 py-3 text-sm text-[var(--text-muted)] ${className}`}>{children}</p>;
}

/** Generic table. `totals` renders a bold TOTAL row under the body. */
function DataTable({
  columns,
  rows,
  rightFrom = 1,
  rank,
  totals,
}: {
  columns: string[];
  rows: string[][];
  rightFrom?: number;
  rank?: boolean;
  totals?: string[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-[var(--text-dim)]">
          <tr>
            {columns.map((c, i) => (
              <th key={c + i} className={`px-3 py-2 font-medium ${i >= rightFrom ? "text-right" : ""}`}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className="border-t border-[var(--border)]">
              {row.map((cell, ci) => {
                const numeric = ci >= rightFrom;
                return (
                  <td
                    key={ci}
                    className={`px-3 py-2.5 ${ci === 0 && rank ? "font-medium" : ""} ${
                      numeric ? "text-right font-semibold tabular-nums text-[var(--text)]" : "text-[var(--text)]"
                    }`}
                  >
                    {ci === 0 && rank ? (
                      <span className="mr-2 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--gold)]/15 text-[10px] font-bold text-[var(--gold-dim)]">{ri + 1}</span>
                    ) : null}
                    {cell}
                  </td>
                );
              })}
            </tr>
          ))}
          {totals && (
            <tr className="border-t-2 border-[var(--gold)]/50 bg-[var(--gold)]/5">
              {totals.map((cell, ci) => (
                <td
                  key={ci}
                  className={`px-3 py-2.5 text-sm font-bold ${ci >= rightFrom ? "text-right tabular-nums" : ""} text-[var(--text)]`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Orders table with money columns and a TOTAL row that always matches the export. */
function OrdersTable({ orders }: { orders: ReportResponse["recentOrders"] }) {
  if (orders.length === 0) return <Empty text="No orders match this view." />;
  const t = orders.reduce(
    (acc, o) => ({
      items: acc.items + o.itemCount,
      itemsTotal: acc.itemsTotal + o.itemsTotal,
      discount: acc.discount + o.discount,
      tax: acc.tax + o.tax,
      total: acc.total + o.total,
    }),
    { items: 0, itemsTotal: 0, discount: 0, tax: 0, total: 0 }
  );
  return (
    <Section title={`Orders (${orders.length})`}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-[var(--text-dim)]">
            <tr>
              <th className="px-3 py-2 font-medium">Order</th>
              <th className="px-3 py-2 font-medium">Date &amp; time</th>
              <th className="px-3 py-2 font-medium">Customer</th>
              <th className="px-3 py-2 font-medium">Type</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Payment</th>
              <th className="px-3 py-2 text-right font-medium">Items</th>
              <th className="px-3 py-2 text-right font-medium">Discount</th>
              <th className="px-3 py-2 text-right font-medium">Tax</th>
              <th className="px-3 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {orders.slice(0, 300).map((o) => (
              <tr key={o.id} className="border-t border-[var(--border)]">
                <td className="px-3 py-2.5 font-display font-bold text-[var(--gold-bright)]">#{o.orderNumber}</td>
                <td className="px-3 py-2.5 text-[var(--text-muted)]">{bizStamp(o.createdAt)}</td>
                <td className="px-3 py-2.5 text-[var(--text)]">
                  {o.customerName}
                  {o.tableNumber != null && <span className="ml-1 text-xs text-[var(--text-dim)]">· T{String(o.tableNumber).padStart(2, "0")}</span>}
                  {o.waiterName && <span className="block text-xs text-[var(--text-dim)]">Waiter: {o.waiterName}</span>}
                </td>
                <td className="px-3 py-2.5 text-[var(--text-muted)]">{o.orderTypeLabel}</td>
                <td className="px-3 py-2.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      o.refunded
                        ? "bg-[var(--danger)]/10 text-[var(--danger)]"
                        : o.status === "CANCELLED"
                          ? "bg-[var(--danger)]/10 text-[var(--danger)]"
                          : o.status === "NEW"
                            ? "bg-[var(--info)]/10 text-[var(--info)]"
                            : "bg-[var(--success)]/10 text-[var(--success)]"
                    }`}
                  >
                    {o.statusLabel}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-[var(--text-muted)]">{o.paymentMethodLabel}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text-muted)]">{o.itemCount}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text-muted)]">{o.discount > 0 ? `−${formatMoney(o.discount)}` : "—"}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-[var(--text-muted)]">{formatMoney(o.tax)}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-[var(--text)]">{formatMoney(o.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-[var(--gold)]/50 bg-[var(--gold)]/5 text-[var(--text)]">
              <td className="px-3 py-2.5 font-bold" colSpan={6}>
                TOTAL ({orders.length} order{orders.length === 1 ? "" : "s"})
                {orders.length > 300 && <span className="ml-1 font-normal text-[var(--text-dim)]">· showing first 300</span>}
              </td>
              <td className="px-3 py-2.5 text-right font-bold tabular-nums">{t.items}</td>
              <td className="px-3 py-2.5 text-right font-bold tabular-nums">{formatMoney(t.discount)}</td>
              <td className="px-3 py-2.5 text-right font-bold tabular-nums">{formatMoney(t.tax)}</td>
              <td className="px-3 py-2.5 text-right font-bold tabular-nums">{formatMoney(t.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Section>
  );
}

/** One-line KPI strip shown above every sub-report so totals are always visible. */
function SummaryStrip({ data }: { data: ReportResponse }) {
  const s = data.summary;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <Stat label="Orders (sold)" value={String(s.soldOrders)} hint={`${s.totalOrders} in period`} />
      <Stat label="Total collected" value={formatMoney(s.totalCollected)} tone="text-[var(--gold-dim)]" hint="incl. tax" />
      <Stat label="Net sales" value={formatMoney(s.netSales)} hint="excl. tax" />
      <Stat label="Discounts" value={formatMoney(s.discountsGiven)} hint={`${s.ordersWithDiscount} order(s)`} />
      <Stat label="Tax collected" value={formatMoney(s.taxCollected)} />
      <Stat label="Avg order value" value={formatMoney(s.averageOrderValue)} tone="text-[var(--info)]" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Manager                                                              */
/* ------------------------------------------------------------------ */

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
  const [orderType, setOrderType] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");

  const [data, setData] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [isAdmin, setIsAdmin] = useState(false);
  const [pinPanel, setPinPanel] = useState(false);
  const [probing, setProbing] = useState(true);
  const [locking, setLocking] = useState(false);

  const subs =
    view === "sales" ? SALES_SUBS : view === "orders" ? ORDER_SUBS : view === "menu" ? MENU_SUBS : view === "pnl" ? PNL_SUBS : [];

  /** Custom ranges need both dates; from > to is swapped (the server swaps too). */
  const customRange = useMemo(() => {
    if (period !== "custom") return null;
    if (!from || !to) return { ok: false as const, reason: "Pick both a start and an end date." };
    const swapped = from > to;
    const a = swapped ? to : from;
    const b = swapped ? from : to;
    const days = rangeDays(a, b);
    if (days > MAX_RANGE_DAYS) {
      return { ok: false as const, reason: `That range is ${days} days. Reports cover at most ${MAX_RANGE_DAYS} days (2 years).` };
    }
    return { ok: true as const, from: a, to: b, swapped, days };
  }, [period, from, to]);

  const customBlocked = period === "custom" && customRange !== null && !customRange.ok;

  const load = useCallback(async () => {
    if (!unlocked) return;
    if (period === "custom" && (!customRange || !customRange.ok)) return;
    setLoading(true);
    setLoadError(null);
    const params = new URLSearchParams();
    params.set("view", view);
    if (view === "home") {
      // The landing dashboard is a rolling weekly overview.
      params.set("preset", "weekly");
    } else {
      params.set("report", sub);
      if (period === "custom" && customRange?.ok) {
        params.set("from", customRange.from);
        params.set("to", customRange.to);
      } else {
        params.set("preset", period);
      }
    }
    if (orderType) params.set("orderType", orderType);
    if (paymentMethod) params.set("paymentMethod", paymentMethod);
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
  }, [unlocked, view, sub, period, customRange, orderType, paymentMethod]);

  useEffect(() => {
    if (!unlocked) return;
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load, unlocked]);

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
    setPeriod(key === "sales" ? "weekly" : "monthly");
  }

  function goHome() {
    setView("home");
    setSub("overview");
  }

  // ---- Export (one builder feeds Excel, PDF and therefore the screen) ----
  const activeLabel = view === "home" ? "Dashboard" : subLabel(subs, sub);
  // Pure + cheap (arrays only), so it is rebuilt per render instead of memoized.
  const exportSpec = data
    ? buildReportExport({ view, sub: view === "home" ? "overview" : sub, subLabel: activeLabel, data })
    : null;

  function doExcel() {
    if (!data || !exportSpec) return;
    exportWorkbook({
      filename: `foodizo-reports-${view}-${sub}-${data.from}_to_${data.to}`,
      sheets: exportSpec.sheets,
    });
    toast.success(`Excel exported — ${exportSpec.sheets.length} sheets.`);
  }

  function doPdf() {
    if (!data || !exportSpec) return;
    // PDF prints the active sub-report (falling back to the Summary sheet).
    const sheet = exportSpec.sheets[1] ?? exportSpec.sheets[0];
    exportPdf({
      title: `Cafe Foodizo — ${activeLabel}`,
      subtitle: `${data.restaurant} · ${data.from} to ${data.to} (${data.timezone})`,
      meta: exportSpec.meta,
      columns: sheet.columns,
      rows: sheet.rows,
      totals: sheet.totals,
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
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Last 7 days at a glance {data ? `· ${data.from} → ${data.to} (${data.timezone})` : ""}. Pick a report below for detail.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" disabled={!data || loading} onClick={doExcel} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm disabled:opacity-50">
              <FileSpreadsheet className="h-4 w-4" /> Export Excel
            </button>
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

        {loading && !data && <LoadingBlock label="Loading dashboard…" />}
        {loadError && <p className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-3 text-sm text-[var(--danger)]">{loadError}</p>}

        {data && (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
              <Stat label="Total collected" value={formatMoney(data.summary.totalCollected)} tone="text-[var(--gold-dim)]" hint="incl. tax" />
              <Stat label="Net sales" value={formatMoney(data.summary.netSales)} hint="excl. tax" />
              <Stat label="Orders (sold)" value={String(data.summary.soldOrders)} hint={`${data.summary.totalOrders} in period`} />
              <Stat label="Avg order value" value={formatMoney(data.summary.averageOrderValue)} tone="text-[var(--info)]" />
              <Stat label="Discounts" value={formatMoney(data.summary.discountsGiven)} hint={`${data.summary.rewardPointsRedeemed} pts redeemed`} />
              <Stat label="Net profit" value={formatMoney(data.summary.netProfit)} tone={data.summary.netProfit < 0 ? "text-[var(--danger)]" : "text-[var(--success)]"} hint="after COGS & expenses" />
            </div>

            <Section title="Revenue — last 7 days">
              {data.daily.every((d) => d.revenue === 0) ? (
                <Empty text="No sales in the last 7 days." />
              ) : (
                <AreaTrendChart data={data.daily.map((d) => ({ label: bizDayLabel(d.date), value: d.revenue }))} formatValue={(v) => formatMoney(v)} />
              )}
            </Section>

            <div className="grid gap-6 lg:grid-cols-2">
              <Section title="Orders by status">
                {data.ordersByStatus.every((r) => r.count === 0) ? (
                  <Empty />
                ) : (
                  <DonutChart
                    data={data.ordersByStatus.filter((r) => r.count > 0).map((r) => ({ label: r.label, value: r.count }))}
                    centerLabel="Orders"
                    centerValue={String(data.summary.totalOrders)}
                    formatValue={(v) => `${v}`}
                  />
                )}
              </Section>
              <Section title="Top products (7 days)">
                {data.products.length === 0 ? (
                  <Empty text="No menu sales in the last 7 days." />
                ) : (
                  <HBarChart data={data.products.slice(0, 8).map((p) => ({ label: p.name, value: p.quantity }))} formatValue={(v) => `${v} sold`} />
                )}
              </Section>
            </div>
          </>
        )}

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

  const typeOptions = data?.availableFilters.orderTypes ?? [];
  const methodOptions = data?.availableFilters.paymentMethods ?? [];
  const hasCategoryFilters = Boolean(orderType || paymentMethod);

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

      {/* Period + category filters — every choice re-fetches and re-shapes the report AND the export. */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-3 shadow-[var(--shadow)]">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-xl bg-[var(--bg-soft)] p-1 text-xs">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPeriod(p.key)}
                className={`rounded-lg px-3 py-1.5 font-medium transition ${p.key === period ? "bg-[var(--gold)] text-[var(--on-gold)]" : "text-[var(--text-muted)] hover:text-[var(--text)]"}`}
              >
                {p.label}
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
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <select
              value={orderType}
              onChange={(e) => setOrderType(e.target.value)}
              className="input-theme rounded-xl px-3 py-1.5 text-sm"
              aria-label="Filter by order type"
            >
              <option value="">All order types</option>
              {typeOptions.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="input-theme rounded-xl px-3 py-1.5 text-sm"
              aria-label="Filter by payment method"
            >
              <option value="">All payment methods</option>
              {methodOptions.map((m) => (
                <option key={m} value={m}>{m.replace(/_/g, " ")}</option>
              ))}
            </select>
          </div>
        </div>
        {(customBlocked || (period === "custom" && !customRange)) && (
          <p className="mt-2 text-xs text-[var(--text-dim)]">
            {period === "custom" && !customRange ? "Choose a start and end date to load the report." : (customRange as { reason: string }).reason}
          </p>
        )}
        {period === "custom" && customRange?.ok && customRange.swapped && (
          <p className="mt-2 text-xs text-[var(--text-dim)]">Start is after end — dates were swapped automatically.</p>
        )}
        {hasCategoryFilters && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {orderType && (
              <button type="button" onClick={() => setOrderType("")} className="inline-flex items-center gap-1 rounded-full border border-[var(--gold)]/40 bg-[var(--gold)]/10 px-3 py-1 text-xs font-medium text-[var(--gold-dim)]">
                Type: {typeOptions.find((t) => t.value === orderType)?.label ?? orderType} <X className="h-3 w-3" />
              </button>
            )}
            {paymentMethod && (
              <button type="button" onClick={() => setPaymentMethod("")} className="inline-flex items-center gap-1 rounded-full border border-[var(--gold)]/40 bg-[var(--gold)]/10 px-3 py-1 text-xs font-medium text-[var(--gold-dim)]">
                Payment: {paymentMethod.replace(/_/g, " ")} <X className="h-3 w-3" />
              </button>
            )}
            <button type="button" onClick={() => { setOrderType(""); setPaymentMethod(""); }} className="text-xs text-[var(--text-muted)] underline hover:text-[var(--text)]">
              Clear filters
            </button>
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
            className={`rounded-full px-4 py-2 text-sm font-medium transition ${sub === s.key ? "bg-[var(--gold)] text-[var(--on-gold)] shadow-sm" : "border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:border-[var(--gold)]"}`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {loading && <p className="py-8 text-center text-sm text-[var(--text-muted)]">Loading report…</p>}
      {loadError && !loading && <p className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-3 text-sm text-[var(--danger)]">{loadError}</p>}

      {!loading && data && (
        <div className="space-y-6">
          <SummaryStrip data={data} />
          {view === "sales" && <SalesView sub={sub} data={data} />}
          {view === "orders" && <OrdersView sub={sub} data={data} />}
          {view === "menu" && <MenuView sub={sub} data={data} />}
          {view === "pnl" && <PnlView sub={sub} data={data} isAdmin={isAdmin} onChanged={() => void load()} />}
        </div>
      )}

      <p className="text-xs text-[var(--text-dim)]">
        Period: {data ? `${data.from} → ${data.to} (${data.days} day${data.days === 1 ? "" : "s"}, ${data.timezone})` : "—"} ·
        {" "}Sales count completed/reported orders that were not refunded. The Excel export contains exactly the figures shown here.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Views                                                                */
/* ------------------------------------------------------------------ */

function SalesView({ sub, data }: { sub: string; data: ReportResponse }) {
  const s = data.summary;
  if (sub === "hourly") {
    return (
      <div className="space-y-6">
        <Section title="Hourly Sales (business hours, PKT)">
          <BarChart
            data={data.hourly.filter((h) => h.orders > 0).map((h) => ({ label: `${String(h.hour).padStart(2, "0")}:00`, value: h.revenue }))}
            formatValue={(v) => formatMoney(v)}
          />
        </Section>
        <Section title="Hourly Order Volume">
          <AreaTrendChart
            data={data.hourly.filter((h) => h.orders > 0).map((h) => ({ label: `${String(h.hour).padStart(2, "0")}:00`, value: h.orders }))}
            color="#1d4ed8"
            formatValue={(v) => `${v} orders`}
            xLabelEvery={3}
          />
        </Section>
        <Section title="Detail">
          <DataTable
            columns={["Hour", "Orders", "Revenue"]}
            rows={data.hourly.filter((h) => h.orders > 0).map((h) => [`${String(h.hour).padStart(2, "0")}:00`, String(h.orders), formatMoney(h.revenue)])}
            totals={[
              "TOTAL",
              String(data.hourly.reduce((t, h) => t + h.orders, 0)),
              formatMoney(data.hourly.reduce((t, h) => t + h.revenue, 0)),
            ]}
          />
        </Section>
      </div>
    );
  }
  if (sub === "type") {
    const rows = data.byType.filter((t) => t.count > 0);
    return (
      <div className="space-y-6">
        <Section title="Sales by Order Type">
          {rows.length === 0 ? (
            <Empty />
          ) : (
            <DonutChart
              data={rows.map((t) => ({ label: t.label, value: t.revenue }))}
              centerLabel="Revenue"
              centerValue={formatMoney(rows.reduce((t, x) => t + x.revenue, 0))}
              formatValue={(v) => formatMoney(v)}
            />
          )}
        </Section>
        <Section title="Detail">
          <DataTable
            columns={["Order Type", "Orders", "Revenue"]}
            rows={rows.map((t) => [t.label, String(t.count), formatMoney(t.revenue)])}
            totals={["TOTAL", String(rows.reduce((t, x) => t + x.count, 0)), formatMoney(rows.reduce((t, x) => t + x.revenue, 0))]}
          />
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
              data={data.byPayment.map((p) => ({ label: p.label, value: p.revenue }))}
              centerLabel="Revenue"
              centerValue={formatMoney(data.byPayment.reduce((t, x) => t + x.revenue, 0))}
              formatValue={(v) => formatMoney(v)}
            />
          )}
        </Section>
        <Section title="Detail">
          {data.byPayment.length === 0 ? (
            <Empty />
          ) : (
            <DataTable
              columns={["Method", "Orders", "Revenue"]}
              rows={data.byPayment.map((p) => [p.label, String(p.count), formatMoney(p.revenue)])}
              totals={["TOTAL", String(data.byPayment.reduce((t, x) => t + x.count, 0)), formatMoney(data.byPayment.reduce((t, x) => t + x.revenue, 0))]}
            />
          )}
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
          <DataTable
            columns={["Branch", "Orders", "Revenue"]}
            rows={data.byBranch.map((b) => [b.name, String(b.count), formatMoney(b.revenue)])}
            totals={["TOTAL", String(data.byBranch.reduce((t, b) => t + b.count, 0)), formatMoney(data.byBranch.reduce((t, b) => t + b.revenue, 0))]}
          />
        </Section>
      </div>
    );
  }
  if (sub === "cashier") {
    return (
      <Section title="Sales by Cashier">
        {!data.capabilities.cashierAttribution && <InfoNote>No order in this period has an assigned waiter, so per-waiter totals are empty. Pick the waiter in the print dialog to attribute a bill.</InfoNote>}
        <DataTable columns={["Waiter", "Role", "Orders", "Revenue"]} rows={data.byCashier.map((c) => [c.name, c.role, String(c.count), formatMoney(c.revenue)])} rightFrom={2} />
      </Section>
    );
  }
  if (sub === "grossnet") {
    return (
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Gross Sales" value={formatMoney(s.grossSales)} hint="before discounts" />
          <Stat label="Discounts Given" value={`−${formatMoney(s.discountsGiven)}`} tone="text-[var(--danger)]" hint={`${s.discountRate}% of gross`} />
          <Stat label="Net Sales" value={formatMoney(s.netSales)} tone="text-[var(--gold-dim)]" hint="before tax" />
          <Stat label="Tax + Total" value={formatMoney(s.totalCollected)} tone="text-[var(--success)]" hint={`incl. ${formatMoney(s.taxCollected)} tax`} />
        </div>
        <Section title="Gross vs Net Comparison">
          <BarChart
            data={[
              { label: "Gross Sales", value: s.grossSales, color: "#a8823b" },
              { label: "Discounts", value: s.discountsGiven, color: "#d1342e" },
              { label: "Net Sales", value: s.netSales, color: "#15803d" },
              { label: "Tax", value: s.taxCollected, color: "#1d4ed8" },
              { label: "Total Collected", value: s.totalCollected, color: "#7e22ce" },
            ]}
            formatValue={(v) => formatMoney(v)}
            height={200}
          />
        </Section>
        <InfoNote>
          Gross Sales = menu price × quantity before discounts. Net Sales = Gross − Discounts (tax excluded). Total Collected = Net Sales + Tax — the amount on the printed bills.
        </InfoNote>
      </div>
    );
  }
  // overview
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total Collected" value={formatMoney(s.totalCollected)} tone="text-[var(--gold-dim)]" hint="incl. tax" />
        <Stat label="Net Sales" value={formatMoney(s.netSales)} hint="excl. tax" />
        <Stat label="Orders (sold)" value={String(s.soldOrders)} hint={`${s.cancelledOrders} cancelled · ${s.refundedOrders} refunded`} />
        <Stat label="Avg Order Value" value={formatMoney(s.averageOrderValue)} tone="text-[var(--info)]" />
      </div>
      <Section title="Revenue trend by day">
        {data.daily.every((d) => d.revenue === 0) ? <Empty /> : (
          <AreaTrendChart
            data={data.daily.map((d) => ({ label: bizDayLabel(d.date), value: d.revenue }))}
            formatValue={(v) => formatMoney(v)}
            xLabelEvery={Math.max(1, Math.ceil(data.daily.length / 8))}
          />
        )}
      </Section>
      <Section title="Daily revenue & order volume">
        {data.daily.every((d) => d.revenue === 0) ? <Empty /> : (
          <div className="space-y-6">
            <BarChart data={data.daily.slice(-14).map((d) => ({ label: bizDayLabel(d.date), value: d.revenue }))} formatValue={(v) => formatMoney(v)} />
            <AreaTrendChart data={data.daily.map((d) => ({ label: bizDayLabel(d.date), value: d.orders }))} color="#c2660a" formatValue={(v) => `${v} orders`} xLabelEvery={Math.max(1, Math.ceil(data.daily.length / 8))} />
          </div>
        )}
      </Section>
      <Section title="Sales by day (detail)">
        {data.daily.every((d) => d.revenue === 0) ? <Empty /> : (
          <ul className="space-y-3">
            {data.daily.slice(-31).map((d) => (
              <BarRow key={d.date} label={bizDayLabel(d.date)} value={d.revenue} max={Math.max(1, ...data.daily.map((x) => x.revenue))} right={`${formatMoney(d.revenue)} · ${d.orders} orders`} />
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
        <Stat label="Sold Orders" value={String(s.soldOrders)} />
        <Stat label="Avg Order Value" value={formatMoney(s.averageOrderValue)} tone="text-[var(--gold-dim)]" hint="incl. tax" />
        <Stat label="Total Collected" value={formatMoney(s.totalCollected)} tone="text-[var(--success)]" />
      </div>
    );
  }
  if (sub === "bydate") {
    return (
      <div className="space-y-6">
        <Section title="Order Count by Date">
          <BarChart
            data={data.daily.slice(-31).map((d) => ({ label: bizDayLabel(d.date), value: d.orders, color: "#1d4ed8" }))}
            formatValue={(v) => `${v}`}
          />
        </Section>
        <Section title="Detail">
          <DataTable
            columns={["Date", "Orders"]}
            rows={data.daily.map((d) => [bizDayLabel(d.date), String(d.orders)])}
            rightFrom={1}
            totals={["TOTAL", String(data.daily.reduce((t, d) => t + d.orders, 0))]}
          />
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
          <DataTable
            columns={["Status", "Count", "Value"]}
            rows={data.ordersByStatus.map((r) => [r.label, String(r.count), formatMoney(r.revenue)])}
            totals={[
              "TOTAL",
              String(data.ordersByStatus.reduce((t, r) => t + r.count, 0)),
              formatMoney(data.ordersByStatus.reduce((t, r) => t + r.revenue, 0)),
            ]}
          />
        </Section>
        <OrdersTable orders={data.recentOrders} />
      </div>
    );
  }
  // Status / type filtered lists — same predicate as the Excel export.
  const list = filterOrdersForSub(data, sub);
  const total = list.reduce((t, o) => t + o.total, 0);
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Matching Orders" value={String(list.length)} />
        <Stat label="Total Value" value={formatMoney(total)} tone="text-[var(--gold-dim)]" hint="incl. tax" />
        <Stat label="Total Items" value={String(list.reduce((t, o) => t + o.itemCount, 0))} />
      </div>
      {sub === "delivery" && !data.capabilities.delivery && (
        <InfoNote>No delivery orders were recorded in this period.</InfoNote>
      )}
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
          {data.categories.length === 0 ? <Empty /> : (
            <DonutChart
              data={data.categories.map((c) => ({ label: c.name, value: c.revenue }))}
              centerLabel="Revenue"
              centerValue={formatMoney(data.categories.reduce((t, c) => t + c.revenue, 0))}
              formatValue={(v) => formatMoney(v)}
            />
          )}
        </Section>
        <Section title="Category-wise Sales">
          {data.categories.length === 0 ? <Empty /> : (
            <HBarChart data={data.categories.map((c) => ({ label: `${c.name} · ${c.quantity} sold`, value: c.revenue }))} formatValue={(v) => formatMoney(v)} max={max} />
          )}
        </Section>
        <Section title="Detail">
          <DataTable
            columns={["Category", "Qty Sold", "Revenue"]}
            rows={data.categories.map((c) => [c.name, String(c.quantity), formatMoney(c.revenue)])}
            totals={[
              "TOTAL",
              String(data.categories.reduce((t, c) => t + c.quantity, 0)),
              formatMoney(data.categories.reduce((t, c) => t + c.revenue, 0)),
            ]}
          />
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
          {data.addons.length === 0 ? (
            <Empty text="No add-ons were recorded in this period." />
          ) : (
            <DataTable
              columns={["Add-on", "Qty", "Revenue"]}
              rows={data.addons.map((a) => [a.name, String(a.quantity), formatMoney(a.revenue)])}
              totals={[
                "TOTAL",
                String(data.addons.reduce((t, a) => t + a.quantity, 0)),
                formatMoney(data.addons.reduce((t, a) => t + a.revenue, 0)),
              ]}
            />
          )}
        </Section>
      </div>
    );
  }
  if (sub === "combos") {
    return (
      <Section title="Combo / Deal Sales">
        {data.combos.length === 0 ? (
          <Empty text="No combo or deal items were sold in this period." />
        ) : (
          <DataTable
            columns={["Combo", "Category", "Qty", "Revenue"]}
            rows={data.combos.map((p) => [p.name, p.category, String(p.quantity), formatMoney(p.revenue)])}
            rightFrom={2}
            totals={[
              "TOTAL",
              "",
              String(data.combos.reduce((t, p) => t + p.quantity, 0)),
              formatMoney(data.combos.reduce((t, p) => t + p.revenue, 0)),
            ]}
          />
        )}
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
            rightFrom={2}
            rank
            totals={[
              "TOTAL",
              "",
              String(products.reduce((t, p) => t + p.quantity, 0)),
              formatMoney(products.reduce((t, p) => t + p.revenue, 0)),
            ]}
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
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="COGS" value={formatMoney(s.cogs)} hint="recorded product costs" />
          <Stat label="Food Cost %" value={`${s.foodCostPct.toFixed(1)}%`} tone="text-[var(--gold-dim)]" hint="COGS ÷ net sales" />
          <Stat label="Gross Profit" value={formatMoney(s.grossProfit)} tone="text-[var(--success)]" hint="net sales − COGS" />
          <Stat label="Missing Costs" value={String(s.missingCostLines)} tone={s.missingCostLines > 0 ? "text-[var(--danger)]" : undefined} hint="sold lines without a cost" />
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
          <DataTable
            columns={["Item", "Revenue", "Cost", "Profit"]}
            rows={data.products.map((p) => [p.name, formatMoney(p.revenue), p.missingCost ? "—" : formatMoney(p.cost), p.missingCost ? "—" : formatMoney(p.revenue - p.cost)])}
            totals={[
              "TOTAL",
              formatMoney(data.products.reduce((t, p) => t + p.revenue, 0)),
              s.missingCostLines > 0 ? "—" : formatMoney(s.cogs),
              s.missingCostLines > 0 ? "—" : formatMoney(data.products.reduce((t, p) => t + (p.revenue - p.cost), 0)),
            ]}
          />
        </Section>
      </div>
    );
  }
  if (sub === "category") {
    return (
      <div className="space-y-6">
        <Section title="Category revenue vs cost">
          {data.categories.length === 0 ? <Empty /> : (
            <>
              <BarChart
                data={data.categories.map((c) => ({
                  label: c.name,
                  value: c.revenue,
                  compareValue: c.missingCost ? 0 : c.cost,
                  color: "#15803d",
                }))}
                series={{ primary: "Revenue", compare: "Cost", compareColor: "#d1342e" }}
                formatValue={(v) => formatMoney(v)}
                height={260}
              />
              {data.categories.some((c) => c.missingCost) && (
                <InfoNote className="mt-3">Categories with no recorded product cost are drawn with a zero cost bar, so their profit is shown as “—” below.</InfoNote>
              )}
            </>
          )}
        </Section>
        <Section title="Profit by Category">
          <DataTable
            columns={["Category", "Revenue", "Cost", "Profit"]}
            rows={data.categories.map((c) => [c.name, formatMoney(c.revenue), c.missingCost ? "—" : formatMoney(c.cost), c.missingCost ? "—" : formatMoney(c.revenue - c.cost)])}
            totals={[
              "TOTAL",
              formatMoney(data.categories.reduce((t, c) => t + c.revenue, 0)),
              formatMoney(data.categories.reduce((t, c) => t + c.cost, 0)),
              formatMoney(data.categories.reduce((t, c) => t + (c.revenue - c.cost), 0)),
            ]}
          />
        </Section>
      </div>
    );
  }
  if (sub === "branch") {
    return (
      <Section title="Profit by Branch">
        <DataTable
          columns={["Branch", "Revenue", "COGS", "Expenses", "Net Profit"]}
          rows={data.byBranch.map((b) => [b.name, formatMoney(b.revenue), formatMoney(b.cogs), formatMoney(b.expenses), formatMoney(b.profit)])}
          rightFrom={1}
          totals={[
            "TOTAL",
            formatMoney(data.byBranch.reduce((t, b) => t + b.revenue, 0)),
            formatMoney(data.byBranch.reduce((t, b) => t + b.cogs, 0)),
            formatMoney(data.byBranch.reduce((t, b) => t + b.expenses, 0)),
            formatMoney(data.byBranch.reduce((t, b) => t + b.profit, 0)),
          ]}
        />
      </Section>
    );
  }
  if (sub === "discount") {
    return (
      <div className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Discounts Given" value={formatMoney(s.discountsGiven)} tone="text-[var(--danger)]" hint={`${s.ordersWithDiscount} order(s) discounted`} />
          <Stat label="Discount Rate" value={`${s.discountRate.toFixed(1)}%`} hint="discounts ÷ gross sales" />
          <Stat label="Gross Sales" value={formatMoney(s.grossSales)} hint="before discounts" />
          <Stat label="Reward Points Redeemed" value={String(s.rewardPointsRedeemed)} tone="text-[var(--gold-dim)]" />
        </div>
        <Section title="Discount / reward breakdown">
          {data.rewards.length === 0 ? (
            <Empty text="No discounts or reward redemptions in this period." />
          ) : (
            <>
              <HBarChart data={data.rewards.map((r) => ({ label: r.name, value: r.amount, color: "#c2660a" }))} formatValue={(v) => formatMoney(v)} />
              <div className="mt-4">
                <DataTable
                  columns={["Reward / Discount", "Orders", "Discount Given", "Points"]}
                  rows={data.rewards.map((r) => [r.name, String(r.orders), formatMoney(r.amount), String(r.points)])}
                  rightFrom={1}
                  totals={[
                    "TOTAL",
                    String(data.rewards.reduce((t, r) => t + r.orders, 0)),
                    formatMoney(data.rewards.reduce((t, r) => t + r.amount, 0)),
                    String(data.rewards.reduce((t, r) => t + r.points, 0)),
                  ]}
                />
              </div>
            </>
          )}
        </Section>
        <InfoNote>
          Discounts reduce Net Sales: {formatMoney(s.grossSales)} gross − {formatMoney(s.discountsGiven)} discounts = {formatMoney(s.netSales)} net (tax excluded).
        </InfoNote>
      </div>
    );
  }
  // overview
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Net Sales" value={formatMoney(s.netSales)} hint="excl. tax" />
        <Stat label="COGS" value={formatMoney(s.cogs)} tone="text-[var(--danger)]" hint="recorded product costs" />
        <Stat label="Gross Profit" value={formatMoney(s.grossProfit)} tone="text-[var(--success)]" />
        <Stat label="Net Profit" value={formatMoney(s.netProfit)} tone={s.netProfit < 0 ? "text-[var(--danger)]" : "text-[var(--success)]"} hint="after expenses" />
      </div>
      {!data.capabilities.costsRecorded && (
        <InfoNote>
          {s.missingCostLines > 0
            ? `Some sold products have no cost recorded (${s.missingCostLines} lines). Net profit is therefore a partial estimate, not a complete figure.`
            : "No product costs are recorded yet, so COGS is Rs. 0 and net profit overstates the real result. Add costs in Menu → Edit Product."}
        </InfoNote>
      )}
      {data.expenses.length === 0 && (
        <InfoNote>No expenses were recorded in this period. Add them in Profit &amp; Loss → Expenses so net profit reflects running costs.</InfoNote>
      )}
      <Section title="Sales vs COGS vs Gross Profit">
        <BarChart
          data={[
            { label: "Net Sales", value: s.netSales, color: "#a8823b" },
            { label: "COGS", value: s.cogs, color: "#d1342e" },
            { label: "Gross Profit", value: s.grossProfit, color: "#15803d" },
            { label: "Expenses", value: s.expenseTotal, color: "#c2660a" },
            { label: "Net Profit", value: s.netProfit, color: "#1d4ed8" },
          ]}
          formatValue={(v) => formatMoney(v)}
          height={240}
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
  const arcLength = Math.PI * 80;
  return (
    <div
      className="relative mx-auto w-full max-w-[240px]"
      title={`Food cost ${safe.toFixed(1)}% — target 25–35%`}
    >
      <svg viewBox="0 0 200 110" className="w-full" role="img" aria-label={`Food cost ${safe.toFixed(1)} percent`}>
        <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="var(--bg-soft)" strokeWidth="16" strokeLinecap="round" />
        <path
          d="M 20 100 A 80 80 0 0 1 180 100"
          fill="none"
          stroke={tone}
          strokeWidth="16"
          strokeLinecap="round"
          strokeDasharray={`${(safe / 100) * arcLength} 400`}
          className="transition-all duration-500 ease-out"
        />
        <text x="26" y="106" textAnchor="start" className="fill-[var(--text-dim)]" style={{ fontSize: 9 }}>0%</text>
        <text x="100" y="14" textAnchor="middle" className="fill-[var(--text-dim)]" style={{ fontSize: 9 }}>50%</text>
        <text x="174" y="106" textAnchor="end" className="fill-[var(--text-dim)]" style={{ fontSize: 9 }}>100%</text>
      </svg>
      <div className="absolute inset-x-0 bottom-1 text-center">
        <span className="font-display text-3xl font-bold tabular-nums" style={{ color: tone }}>{safe.toFixed(1)}%</span>
        <p className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">Food cost</p>
      </div>
    </div>
  );
}

/** Group a filtered order list by business date for charting. */
function aggregateOrdersByDate(orders: ReportResponse["recentOrders"]): { label: string; count: number }[] {
  const map = new Map<string, number>();
  for (const o of orders) {
    const key = format(biz(o.createdAt), "yyyy-MM-dd");
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([key, count]) => ({ label: format(new Date(`${key}T12:00:00Z`), "d MMM"), count }));
}

/* ------------------------------------------------------------------ */
/* Expenses panel (unchanged behaviour)                                 */
/* ------------------------------------------------------------------ */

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
                    <td className="px-3 py-2.5 text-[var(--text-muted)]">{format(biz(e.incurredAt), "d MMM yyyy")}</td>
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
              <tfoot>
                <tr className="border-t-2 border-[var(--gold)]/50 bg-[var(--gold)]/5">
                  <td className="px-3 py-2.5 font-bold text-[var(--text)]" colSpan={3}>
                    TOTAL ({data.expenses.length} record{data.expenses.length === 1 ? "" : "s"})
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold tabular-nums text-[var(--danger)]">{formatMoney(data.summary.expenseTotal)}</td>
                  {isAdmin && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* PIN settings (unchanged behaviour)                                   */
/* ------------------------------------------------------------------ */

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
