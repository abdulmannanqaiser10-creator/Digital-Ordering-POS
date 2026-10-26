"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { formatMoney } from "@/lib/utils";
import { toast } from "@/components/ToastProvider";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";

const METHODS = ["CASH", "CARD", "BANK_TRANSFER", "MOBILE_WALLET", "OTHER"] as const;
const STATUSES = ["PENDING", "PAID", "REFUNDED", "FAILED"] as const;

type OrderRow = {
  id: string;
  orderNumber: string;
  customerName: string;
  total: number;
  status: string;
  balance: number;
};

type PaymentRow = {
  id: string;
  amount: number;
  method: string;
  status: string;
  reference: string | null;
  note: string | null;
  createdAt: string;
  order: { id: string; orderNumber: string; customerName: string; total: number } | null;
};

type PaymentsPayload = {
  payments?: PaymentRow[];
  orders?: OrderRow[];
};

const emptyForm = {
  orderId: "",
  amount: "",
  method: "CASH",
  status: "PAID",
  reference: "",
  note: "",
};

const STATUS_STYLE: Record<string, string> = {
  PAID: "bg-[var(--success)]/10 text-[var(--success)] ring-[var(--success)]/25",
  PENDING: "bg-[var(--orange)]/10 text-[var(--orange)] ring-[var(--orange)]/25",
  REFUNDED: "bg-[var(--purple)]/10 text-[var(--purple)] ring-[var(--purple)]/25",
  FAILED: "bg-[var(--danger)]/10 text-[var(--danger)] ring-[var(--danger)]/25",
};

export function PaymentsManager() {
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<PaymentsPayload>("/api/dashboard/payments");
      setPayments(data.payments ?? []);
      setOrders(data.orders ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load payments.");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const collected = useMemo(
    () => payments.filter((p) => p.status === "PAID").reduce((s, p) => s + p.amount, 0),
    [payments]
  );
  const pending = useMemo(
    () => payments.filter((p) => p.status === "PENDING").reduce((s, p) => s + p.amount, 0),
    [payments]
  );
  const outstanding = useMemo(() => orders.reduce((s, o) => s + o.balance, 0), [orders]);

  async function createPayment(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await apiJson("/api/dashboard/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: form.orderId || null,
          amount: Number(form.amount),
          method: form.method,
          status: form.status,
          reference: form.reference.trim() || null,
          note: form.note.trim() || null,
        }),
      });
      toast.success("Payment recorded.");
      setForm(emptyForm);
      await load();
    } catch (e2) {
      toast.error(e2 instanceof ApiError ? e2.message : "Could not record the payment.");
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(payment: PaymentRow, status: string) {
    if (rowBusy) return;
    setRowBusy(true);
    try {
      await apiJson("/api/dashboard/payments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: payment.id, status }),
      });
      toast.success("Payment updated.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update the payment.");
    } finally {
      setRowBusy(false);
    }
  }

  async function removePayment(id: string) {
    if (rowBusy || !confirm("Delete this payment record?")) return;
    setRowBusy(true);
    try {
      await apiJson(`/api/dashboard/payments?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      toast.success("Payment deleted.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not delete the payment.");
    } finally {
      setRowBusy(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading payments…" />;

  if (error && payments.length === 0) {
    return (
      <ErrorBlock
        message={error}
        onRetry={() => {
          setRetrying(true);
          load();
        }}
        retrying={retrying}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl text-[var(--text)] sm:text-3xl">Payments</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Record and track payments against orders, by method and status.
        </p>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-3 py-2 text-xs text-[var(--danger)]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setRetrying(true);
              void load();
            }}
            disabled={retrying}
            className="shrink-0 rounded-lg border border-[var(--danger)]/40 px-2 py-1 font-semibold transition hover:bg-[var(--danger)]/10 disabled:opacity-50"
          >
            {retrying ? "Retrying…" : "Retry"}
          </button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs text-[var(--text-muted)]">Collected</p>
          <p className="mt-1 text-2xl font-semibold text-[var(--success)]">{formatMoney(collected)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-[var(--text-muted)]">Pending</p>
          <p className="mt-1 text-2xl font-semibold text-[var(--orange)]">{formatMoney(pending)}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-[var(--text-muted)]">Outstanding on orders</p>
          <p className="mt-1 text-2xl font-semibold text-[var(--gold)]">{formatMoney(outstanding)}</p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <section className="card p-5">
          <h2 className="font-display font-medium text-[var(--text)]">Record payment</h2>
          <form onSubmit={createPayment} className="mt-4 space-y-3">
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium text-[var(--text)]">Order</span>
              <select
                value={form.orderId}
                onChange={(e) => setForm({ ...form, orderId: e.target.value })}
                className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
              >
                <option value="">No order (walk-in / other)</option>
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} · {o.customerName} · {formatMoney(o.total)}
                    {o.balance > 0 ? ` (${formatMoney(o.balance)} due)` : ""}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="mb-1.5 block font-medium text-[var(--text)]">Amount</span>
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                  placeholder="0"
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1.5 block font-medium text-[var(--text)]">Method</span>
                <select
                  value={form.method}
                  onChange={(e) => setForm({ ...form, method: e.target.value })}
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
                >
                  {METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium text-[var(--text)]">Status</span>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
                className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s[0] + s.slice(1).toLowerCase()}
                  </option>
                ))}
              </select>
            </label>
            <input
              value={form.reference}
              onChange={(e) => setForm({ ...form, reference: e.target.value })}
              placeholder="Reference / transaction ID"
              className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
            />
            <input
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              placeholder="Note"
              className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
            />
            <button
              type="submit"
              disabled={busy || !form.amount.trim()}
              className="btn-primary w-full"
            >
              {busy ? "Recording…" : "Record payment"}
            </button>
          </form>
        </section>

        <section className="space-y-2">
          {payments.length === 0 ? (
            <EmptyBlock
              title="No payments recorded yet"
              hint="Record a payment on the left to start tracking collections against orders."
            />
          ) : (
            payments.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 shadow-[var(--shadow)]"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[var(--text)]">
                    {p.order ? p.order.orderNumber : "Walk-in / other"}
                    {p.order && <span className="text-[var(--text-muted)]"> · {p.order.customerName}</span>}
                  </p>
                  <p className="text-xs text-[var(--text-dim)]">
                    {format(new Date(p.createdAt), "dd MMM yyyy, HH:mm")} · {p.method.replace("_", " ")}
                    {p.reference ? ` · ${p.reference}` : ""}
                    {p.note ? ` · ${p.note}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className={`rounded-full px-2.5 py-1 font-medium ring-1 ${STATUS_STYLE[p.status] ?? ""}`}>
                    {p.status[0] + p.status.slice(1).toLowerCase()}
                  </span>
                  <span className="font-semibold text-[var(--gold-dim)]">{formatMoney(p.amount)}</span>
                  <select
                    value={p.status}
                    disabled={rowBusy}
                    onChange={(e) => changeStatus(p, e.target.value)}
                    className="input-theme rounded-lg px-2 py-1.5 text-xs outline-none focus:border-[var(--gold)] disabled:opacity-50"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s[0] + s.slice(1).toLowerCase()}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={rowBusy}
                    onClick={() => removePayment(p.id)}
                    className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-2.5 py-1.5 text-[var(--danger)] transition hover:bg-[var(--danger)]/[0.12] disabled:opacity-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
