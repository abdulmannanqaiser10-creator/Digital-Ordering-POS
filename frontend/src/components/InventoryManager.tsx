"use client";

import { useCallback, useEffect, useState } from "react";
import { Minus, Plus, AlertTriangle } from "lucide-react";
import { formatMoney } from "@/lib/utils";
import { toast } from "@/components/ToastProvider";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";

type InventoryItem = {
  id: string;
  name: string;
  price: number;
  available: boolean;
  stockQty: number | null;
  lowStockThreshold: number;
  category: { id: string; name: string };
};

type InventoryPayload = { items?: InventoryItem[] };

export function InventoryManager() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { qty: number | null; threshold: number }>>(
    {}
  );
  const [savingId, setSavingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "low">("all");

  const load = useCallback(async () => {
    try {
      const data = await apiJson<InventoryPayload>("/api/dashboard/inventory");
      setItems(data.items ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load inventory.");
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

  function draft(item: InventoryItem) {
    return (
      drafts[item.id] ?? { qty: item.stockQty, threshold: item.lowStockThreshold }
    );
  }

  async function save(item: InventoryItem) {
    const d = draft(item);
    if (savingId) return;
    setSavingId(item.id);
    try {
      const data = await apiJson<{ item: InventoryItem }>("/api/dashboard/inventory", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, stockQty: d.qty, lowStockThreshold: d.threshold }),
      });
      setItems((prev) => prev.map((i) => (i.id === item.id ? data.item : i)));
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      toast.success(`Saved ${item.name}.`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : `Could not save ${item.name}.`);
    } finally {
      setSavingId(null);
    }
  }

  const tracked = items.filter((i) => i.stockQty !== null);
  const lowStock = tracked.filter((i) => (i.stockQty ?? 0) <= i.lowStockThreshold);
  const totalValue = items.reduce(
    (sum, i) => sum + (i.stockQty ?? 0) * i.price,
    0
  );

  const visible =
    filter === "all" ? items : items.filter((i) => i.stockQty !== null && (i.stockQty ?? 0) <= i.lowStockThreshold);

  const grouped = new Map<string, InventoryItem[]>();
  for (const item of visible) {
    const list = grouped.get(item.category.name) ?? [];
    list.push(item);
    grouped.set(item.category.name, list);
  }

  if (loading) return <LoadingBlock label="Loading inventory…" />;

  if (error && items.length === 0) {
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
        <h1 className="font-display text-2xl text-[var(--text)] sm:text-3xl">Inventory</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Track stock for menu items. Items without a stock count are not tracked.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs text-[var(--text-muted)]">Tracked items</p>
          <p className="mt-1 text-2xl font-semibold text-[var(--text)]">{tracked.length}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-[var(--text-muted)]">Low / out of stock</p>
          <p className="mt-1 text-2xl font-semibold text-[var(--danger)]">{lowStock.length}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-[var(--text-muted)]">Stock value</p>
          <p className="mt-1 text-2xl font-semibold text-[var(--gold-dim)]">{formatMoney(totalValue)}</p>
        </div>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setFilter("all")}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            filter === "all"
              ? "bg-[var(--gold)]/15 text-[var(--gold-dim)] ring-1 ring-[var(--gold)]/40"
              : "border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          All items
        </button>
        <button
          type="button"
          onClick={() => setFilter("low")}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
            filter === "low"
              ? "bg-[var(--danger)]/[0.12] text-[var(--danger)] ring-1 ring-[var(--danger)]/40"
              : "border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
          }`}
        >
          Low stock only ({lowStock.length})
        </button>
      </div>

      {visible.length === 0 && (
        <EmptyBlock
          title={filter === "low" ? "Nothing is low on stock" : "No menu items found"}
          hint={
            filter === "low"
              ? "Every tracked item is above its low-stock threshold right now."
              : "Add products from the Menu section, then start tracking their stock here."
          }
        />
      )}

      {[...grouped.entries()].map(([catName, list]) => (
        <section key={catName}>
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wider text-[var(--gold-dim)]">
            {catName}
          </h3>
          <div className="space-y-2">
            {list.map((item) => {
              const d = draft(item);
              const low = d.qty !== null && d.qty <= d.threshold;
              const out = d.qty === 0;
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 shadow-[var(--shadow)]"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-medium text-[var(--text)]">
                      {item.name}
                      {out ? (
                        <span className="flex items-center gap-1 rounded-full bg-[var(--danger)]/[0.12] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger)] ring-1 ring-[var(--danger)]/30">
                          <AlertTriangle className="h-3 w-3" /> Out of stock
                        </span>
                      ) : low ? (
                        <span className="flex items-center gap-1 rounded-full bg-[var(--orange)]/[0.12] px-2 py-0.5 text-[10px] font-semibold text-[var(--orange)] ring-1 ring-[var(--orange)]/30">
                          <AlertTriangle className="h-3 w-3" /> Low stock
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-[var(--text-dim)]">
                      {formatMoney(item.price)} · {item.available ? "Available" : "Hidden"}
                      {d.qty === null ? " · not tracked" : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={d.qty === null}
                        onClick={() =>
                          setDrafts((prev) => ({
                            ...prev,
                            [item.id]: { ...draft(item), qty: Math.max(0, (d.qty ?? 0) - 1) },
                          }))
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] text-[var(--text)] transition hover:border-[var(--gold)]/40 disabled:opacity-40"
                        aria-label={`Decrease stock of ${item.name}`}
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <input
                        type="number"
                        min={0}
                        disabled={d.qty === null}
                        value={d.qty ?? ""}
                        placeholder="—"
                        aria-label={`Stock quantity for ${item.name}`}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [item.id]: {
                              ...draft(item),
                              qty: e.target.value === "" ? null : Math.max(0, Number(e.target.value)),
                            },
                          }))
                        }
                        className="input-theme w-16 rounded-lg px-2 py-1.5 text-center text-sm disabled:opacity-40"
                      />
                      <button
                        type="button"
                        disabled={d.qty === null}
                        onClick={() =>
                          setDrafts((prev) => ({
                            ...prev,
                            [item.id]: { ...draft(item), qty: (d.qty ?? 0) + 1 },
                          }))
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] text-[var(--text)] transition hover:border-[var(--gold)]/40 disabled:opacity-40"
                        aria-label={`Increase stock of ${item.name}`}
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                      <span>Low at</span>
                      <input
                        type="number"
                        min={0}
                        aria-label={`Low stock threshold for ${item.name}`}
                        value={d.threshold}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [item.id]: {
                              ...draft(item),
                              threshold: Math.max(0, Number(e.target.value)),
                            },
                          }))
                        }
                        className="input-theme w-14 rounded-lg px-2 py-1.5 text-center text-sm"
                      />
                    </div>

                    {d.qty === null ? (
                      <button
                        type="button"
                        onClick={() =>
                          setDrafts((prev) => ({
                            ...prev,
                            [item.id]: { ...draft(item), qty: 0 },
                          }))
                        }
                        className="rounded-lg border border-[var(--gold)]/50 bg-[var(--gold)]/10 px-2.5 py-1.5 text-xs font-semibold text-[var(--gold-dim)]"
                      >
                        Start tracking
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDrafts((prev) => ({ ...prev, [item.id]: { ...draft(item), qty: null } }))}
                        className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
                        title="Stop tracking this item"
                      >
                        Stop
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={savingId === item.id}
                      onClick={() => save(item)}
                      className="btn-primary"
                    >
                      {savingId === item.id ? "Saving…" : "Save"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
