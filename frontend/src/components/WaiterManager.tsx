"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ConciergeBell, Pencil, Trash2, X } from "lucide-react";
import { toast } from "@/components/ToastProvider";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";
import { formatMoney } from "@/lib/utils";

type WaiterRange = "today" | "tomorrow" | "all";

type WaiterRow = {
  id: string;
  name: string;
  active: boolean;
  createdAt: string;
  orders: number;
  revenue: number;
};

type WaiterPayload = {
  waiters: WaiterRow[];
  range: WaiterRange;
  period: { day: string } | null;
  totals: { orders: number; revenue: number };
};

const RANGES: { key: WaiterRange; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "tomorrow", label: "Tomorrow" },
  { key: "all", label: "All Time" },
];

function dayLabel(day: string) {
  return new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(new Date(`${day}T12:00:00Z`));
}

export function WaiterManager({ canManage }: { canManage: boolean }) {
  const [range, setRange] = useState<WaiterRange>("today");
  const [waiters, setWaiters] = useState<WaiterRow[]>([]);
  const [totals, setTotals] = useState({ orders: 0, revenue: 0 });
  const [period, setPeriod] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formName, setFormName] = useState("");
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [pendingDelete, setPendingDelete] = useState<WaiterRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<WaiterPayload>(`/api/dashboard/waiters?range=${range}`, {
        cache: "no-store",
      });
      setWaiters(data.waiters);
      setTotals(data.totals);
      setPeriod(data.period ? dayLabel(data.period.day) : "All time");
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load waiters.");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [range]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  // Counts follow the orders as the till prints them, without a manual refresh.
  useEffect(() => {
    if (editingId || pendingDelete) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void load();
    };
    const interval = window.setInterval(refresh, 15_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load, editingId, pendingDelete]);

  async function addWaiter(event: React.FormEvent) {
    event.preventDefault();
    const name = formName.trim();
    if (!canManage || busy) return;
    if (!name) {
      toast.error("Enter the waiter's name.");
      return;
    }
    setBusy(true);
    try {
      await apiJson("/api/dashboard/waiters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      toast.success(`${name} added.`);
      setFormName("");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not add the waiter.");
    } finally {
      setBusy(false);
    }
  }

  async function renameWaiter(id: string) {
    if (!canManage || rowBusy) return;
    const name = editingName.trim();
    if (!name) {
      toast.error("Enter the waiter's name.");
      return;
    }
    setRowBusy(true);
    try {
      await apiJson("/api/dashboard/waiters", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, name }),
      });
      toast.success("Waiter name updated.");
      setEditingId(null);
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update the name.");
    } finally {
      setRowBusy(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete || deleting) return;
    setDeleting(true);
    try {
      await apiJson(`/api/dashboard/waiters?id=${encodeURIComponent(pendingDelete.id)}`, {
        method: "DELETE",
      });
      toast.success(`${pendingDelete.name} removed. Their past bills keep the waiter name.`);
      setPendingDelete(null);
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not remove the waiter.");
    } finally {
      setDeleting(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading waiters…" />;

  if (error && waiters.length === 0) {
    return (
      <ErrorBlock
        message={error}
        onRetry={() => {
          setRetrying(true);
          void load();
        }}
        retrying={retrying}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl text-[var(--text)] sm:text-3xl">Waiter Management</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Waiters saved here appear in the bill print dialog. The one you pick is printed on the
          bill as the Waiter Name and counted below.{" "}
          {canManage ? (
            "Admins can add, rename, and remove waiters."
          ) : (
            <span className="text-[var(--gold-dim)]">Only admins can manage waiters.</span>
          )}
        </p>
        <p className="mt-2 inline-flex rounded-full bg-[var(--bg-soft)] px-3 py-1 text-xs font-medium tabular-nums text-[var(--text-muted)] ring-1 ring-[var(--border)]">
          {totals.orders} completed order{totals.orders === 1 ? "" : "s"} · {formatMoney(totals.revenue)} · {period}
        </p>
      </div>

      <div
        role="group"
        aria-label="Filter order statistics by period"
        className="inline-flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg-soft)] p-1"
      >
        {RANGES.map((option) => {
          const selected = option.key === range;
          return (
            <button
              key={option.key}
              type="button"
              aria-pressed={selected}
              onClick={() => setRange(option.key)}
              className={`rounded-lg px-4 py-2 text-xs font-semibold uppercase tracking-wide transition ${
                selected
                  ? "bg-[var(--gold)] text-[var(--on-gold)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text)]"
              }`}
            >
              {option.label}
            </button>
          );
        })}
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

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        {canManage && (
          <section className="card p-5">
            <h2 className="font-display font-medium text-[var(--text)]">Add waiter</h2>
            <form onSubmit={addWaiter} className="mt-4 space-y-3">
              <input
                required
                value={formName}
                onChange={(event) => setFormName(event.target.value)}
                placeholder="Waiter name"
                maxLength={100}
                aria-label="Waiter name"
                className="input-theme w-full rounded-xl px-3 py-2 text-sm outline-none focus:border-[var(--gold)]"
              />
              <button
                type="submit"
                disabled={busy || !formName.trim()}
                className="btn-primary w-full"
              >
                {busy ? "Adding…" : "Add waiter"}
              </button>
            </form>
          </section>
        )}

        <section className="space-y-2">
          {waiters.length === 0 ? (
            <EmptyBlock
              title="No waiters yet"
              hint={
                canManage
                  ? "Add your first waiter so the print dialog can put a name on the bill."
                  : "Only admins can add waiters here."
              }
            />
          ) : (
            waiters.map((waiter) => (
              <div
                key={waiter.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 shadow-[var(--shadow)]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--gold)]/15 text-[var(--gold-dim)]">
                    <ConciergeBell className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    {editingId === waiter.id ? (
                      <div className="flex items-center gap-2">
                        <input
                          autoFocus
                          value={editingName}
                          onChange={(event) => setEditingName(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") void renameWaiter(waiter.id);
                            if (event.key === "Escape") setEditingId(null);
                          }}
                          disabled={rowBusy}
                          maxLength={100}
                          aria-label={`Rename ${waiter.name}`}
                          className="input-theme w-44 rounded-lg px-2.5 py-1.5 text-sm outline-none focus:border-[var(--gold)]"
                        />
                        <button
                          type="button"
                          onClick={() => void renameWaiter(waiter.id)}
                          disabled={rowBusy}
                          aria-label="Save name"
                          className="rounded-lg border border-[var(--gold)]/45 bg-[var(--gold)]/10 p-1.5 text-[var(--gold-dim)] transition hover:bg-[var(--gold)]/20 disabled:opacity-40"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          disabled={rowBusy}
                          aria-label="Cancel rename"
                          className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-muted)] transition hover:bg-[var(--bg-soft)] disabled:opacity-40"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <p className="font-medium text-[var(--text)]">{waiter.name}</p>
                    )}
                    <p className="text-[11px] text-[var(--text-dim)]">
                      Added{" "}
                      {new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(
                        new Date(waiter.createdAt)
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="rounded-full bg-[var(--bg-soft)] px-2.5 py-1 font-medium tabular-nums text-[var(--text-muted)] ring-1 ring-[var(--border)]">
                    {waiter.orders} completed order{waiter.orders === 1 ? "" : "s"}
                  </span>
                  <span className="tabular-nums text-[var(--text-muted)]">
                    {formatMoney(waiter.revenue)}
                  </span>
                  {!waiter.active && (
                    <span className="rounded-full bg-[var(--danger)]/10 px-2.5 py-1 font-medium text-[var(--danger)] ring-1 ring-[var(--danger)]/25">
                      Inactive
                    </span>
                  )}
                  {canManage && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(editingId === waiter.id ? null : waiter.id);
                          setEditingName(waiter.name);
                        }}
                        disabled={rowBusy || editingId === waiter.id}
                        title="Rename this waiter"
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1.5 text-[var(--text-muted)] transition hover:border-[var(--gold)]/50 hover:text-[var(--gold-dim)] disabled:opacity-40"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span className="sr-only">Rename {waiter.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(waiter)}
                        disabled={rowBusy}
                        title="Remove this waiter"
                        className="rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-2.5 py-1.5 text-[var(--danger)] transition hover:bg-[var(--danger)]/[0.12] disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="sr-only">Remove {waiter.name}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </section>
      </div>

      {pendingDelete && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-3 sm:p-5"
          onClick={() => {
            if (!deleting) setPendingDelete(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-label={`Remove ${pendingDelete.name}`}
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-2xl"
          >
            <h2 className="font-display text-lg">Remove waiter?</h2>
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              <b className="text-[var(--text)]">{pendingDelete.name}</b> will no longer be
              selectable when printing. Orders already billed to them stay, with their name on the
              record.
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                disabled={deleting}
                className="btn-secondary flex-1 rounded-xl px-4 py-2 text-sm disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete()}
                disabled={deleting}
                className="flex-1 rounded-xl bg-[var(--danger)] px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                {deleting ? "Removing…" : "Remove"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
