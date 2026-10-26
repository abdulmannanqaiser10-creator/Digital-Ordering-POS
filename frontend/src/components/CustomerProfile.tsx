"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { format } from "date-fns";
import { formatMoney, normalizeOrderStatus, statusLabel } from "@/lib/utils";
import { ApiError, apiJson } from "@/lib/api";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { toast } from "@/components/ToastProvider";

type CustomerDetail = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

type Stats = {
  totalOrders: number;
  completedOrders: number;
  totalSpent: number;
  avgOrderValue: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  daysSinceLast: number | null;
  segment: string;
};

type OrderItem = {
  id: string;
  itemName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
};

type OrderRow = {
  id: string;
  orderNumber: string;
  status: string;
  total: number;
  tableNumber: number;
  createdAt: string;
  itemCount: number;
  items?: OrderItem[];
};

type FavItem = { name: string; quantity: number; revenue: number };

type ProfilePayload = {
  customer?: CustomerDetail;
  stats?: Stats;
  favoriteItems?: FavItem[];
  recentActivity?: OrderRow[];
};

type ProfileData = {
  customer: CustomerDetail;
  stats: Stats;
  favoriteItems: FavItem[];
  recentActivity: OrderRow[];
};

const SEGMENT_STYLES: Record<string, { label: string; color: string; bg: string; desc: string }> = {
  NEW: {
    label: "New Customer",
    color: "text-[var(--info)]",
    bg: "bg-[var(--info)]/10",
    desc: "Just started ordering",
  },
  REGULAR: {
    label: "Regular Customer",
    color: "text-[var(--success)]",
    bg: "bg-[var(--success)]/10",
    desc: "Multiple completed orders",
  },
  VIP: {
    label: "VIP Customer",
    color: "text-[var(--gold-dim)]",
    bg: "bg-[var(--gold)]/15",
    desc: "High spending / frequent ordering",
  },
  INACTIVE: {
    label: "Inactive",
    color: "text-[var(--danger)]",
    bg: "bg-[var(--danger)]/10",
    desc: "No order in 60+ days",
  },
};

const STATUS_DOT: Record<string, string> = {
  NEW: "bg-[var(--orange)]",
  COMPLETED: "bg-[var(--success)]",
  REPORTED: "bg-[var(--purple)]",
};

const STATUS_CHIP: Record<string, string> = {
  NEW: "bg-[var(--orange)]/10 text-[var(--orange)] ring-[var(--orange)]/25",
  COMPLETED: "bg-[var(--success)]/10 text-[var(--success)] ring-[var(--success)]/25",
  REPORTED: "bg-[var(--purple)]/10 text-[var(--purple)] ring-[var(--purple)]/25",
};

export function CustomerProfile() {
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : "";

  const [data, setData] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesValue, setNotesValue] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);
  const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
  const [expandedItems, setExpandedItems] = useState<Record<string, OrderItem[]>>({});
  const [itemsFailed, setItemsFailed] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    if (!id) {
      setError("This page is missing a customer id.");
      setLoading(false);
      return;
    }
    try {
      const d = await apiJson<ProfilePayload>(`/api/dashboard/customers/${id}`, { cache: "no-store" });
      if (!d.customer || !d.stats) {
        throw new ApiError("The server returned an incomplete customer profile.", 200);
      }
      setData({
        customer: d.customer,
        stats: d.stats,
        favoriteItems: d.favoriteItems ?? [],
        recentActivity: d.recentActivity ?? [],
      });
      setNotesValue(d.customer.notes ?? "");
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load this customer profile.");
      setData(null);
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  function retryLoad() {
    setRetrying(true);
    void load();
  }

  async function saveNotes() {
    if (!id || savingNotes) return;
    setSavingNotes(true);
    const notes = notesValue.trim() || null;
    try {
      const d = await apiJson<{ customer?: CustomerDetail }>(`/api/dashboard/customers/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes }),
      });
      setData((prev) =>
        prev
          ? { ...prev, customer: d.customer ?? { ...prev.customer, notes } }
          : prev
      );
      setEditingNotes(false);
      toast.success("Notes saved.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save the notes. They were not saved.");
    } finally {
      setSavingNotes(false);
    }
  }

  async function toggleOrderItems(orderId: string) {
    if (expandedOrder === orderId) {
      setExpandedOrder(null);
      return;
    }
    setExpandedOrder(orderId);
    if (expandedItems[orderId]) return;
    try {
      const d = await apiJson<{ orders?: { id: string; items?: OrderItem[] }[] }>(
        "/api/dashboard/orders?status="
      );
      const order = (d.orders ?? []).find((o) => o.id === orderId);
      if (order?.items) {
        setExpandedItems((prev) => ({ ...prev, [orderId]: order.items as OrderItem[] }));
      } else {
        setItemsFailed((prev) => ({ ...prev, [orderId]: true }));
        toast.error("This order has no item details available yet.");
      }
    } catch (e) {
      setItemsFailed((prev) => ({ ...prev, [orderId]: true }));
      toast.error(e instanceof ApiError ? e.message : "Could not load the items for this order.");
    }
  }

  if (loading) return <LoadingBlock label="Loading customer profile…" />;

  if (!data) {
    return (
      <div className="space-y-4">
        <ErrorBlock message={error ?? "Could not load this customer profile."} onRetry={retryLoad} retrying={retrying} />
        <div className="flex justify-center">
          <Link href="/dashboard/customers" className="btn-secondary">
            ← Back to customers
          </Link>
        </div>
      </div>
    );
  }

  const { customer, stats, favoriteItems, recentActivity } = data;
  const seg = SEGMENT_STYLES[stats.segment] ?? SEGMENT_STYLES.NEW;

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-xs text-[var(--text-dim)]">
        <Link href="/dashboard/customers" className="transition hover:text-[var(--gold-dim)]">
          Customers
        </Link>
        <span>/</span>
        <span className="text-[var(--text-muted)]">{customer.name}</span>
      </div>

      {/* Customer header */}
      <div className="flex flex-wrap items-start gap-4 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow)]">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[var(--gold)]/15 text-2xl font-bold text-[var(--gold-dim)]">
          {customer.name.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-3">
            <h1 className="font-display text-2xl font-semibold text-[var(--text)]">{customer.name}</h1>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${seg.bg} ${seg.color}`}>
              {seg.label}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-[var(--text-dim)]">{seg.desc}</p>
          <div className="mt-2 flex flex-wrap gap-4 text-sm text-[var(--text-muted)]">
            {customer.phone && <span>📱 {customer.phone}</span>}
            {customer.email && <span>✉️ {customer.email}</span>}
            <span>🗓 Member since {format(new Date(customer.createdAt), "dd MMM yyyy")}</span>
          </div>
        </div>
        <Link
          href="/dashboard/customers"
          className="btn-secondary px-4 py-2 text-sm"
        >
          ← Back to list
        </Link>
      </div>

      {/* Stats cards */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { label: "Total Orders", value: String(stats.totalOrders), icon: "📋", tone: "text-[var(--gold-dim)] bg-[var(--gold)]/15" },
          { label: "Total Spent", value: formatMoney(stats.totalSpent), icon: "💰", tone: "text-[var(--success)] bg-[var(--success)]/10" },
          { label: "Avg Order Value", value: formatMoney(stats.avgOrderValue), icon: "📊", tone: "text-[var(--info)] bg-[var(--info)]/10" },
          { label: "First Order", value: stats.firstOrderAt ? format(new Date(stats.firstOrderAt), "dd MMM yy") : "—", icon: "🎂", tone: "text-[var(--purple)] bg-[var(--purple)]/10" },
          { label: "Last Order", value: stats.lastOrderAt ? format(new Date(stats.lastOrderAt), "dd MMM yy") : "—", icon: "🕐", tone: "text-[var(--orange)] bg-[var(--orange)]/10" },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4 shadow-[var(--shadow)]">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-[var(--text-muted)]">{card.label}</p>
                <p className="mt-1 text-xl font-semibold text-[var(--text)]">{card.value}</p>
              </div>
              <span className={`flex h-9 w-9 items-center justify-center rounded-full text-base ${card.tone}`}>
                {card.icon}
              </span>
            </div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        {/* Order history */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow)]">
          <h2 className="font-display text-base font-medium text-[var(--text)]">Order History</h2>
          <p className="mt-0.5 text-xs text-[var(--text-dim)]">
            {stats.totalOrders} total orders · {stats.completedOrders} completed
          </p>
          {recentActivity.length === 0 ? (
            <p className="mt-4 rounded-xl border border-dashed border-[var(--border)] px-3 py-8 text-center text-sm text-[var(--text-dim)]">
              No orders yet.
            </p>
          ) : (
            <div className="mt-4 space-y-2">
              {recentActivity.map((o) => {
                const orderStatus = normalizeOrderStatus(o.status);
                return (
                <div key={o.id}>
                  <div
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-soft)] px-4 py-3 transition hover:border-[var(--gold)]/50"
                    onClick={() => void toggleOrderItems(o.id)}
                  >
                    <div className="flex items-center gap-3">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[orderStatus] ?? "bg-[var(--text-dim)]"}`} />
                      <div>
                        <p className="text-sm font-medium text-[var(--text)]">{o.orderNumber}</p>
                        <p className="text-[11px] text-[var(--text-dim)]">
                          Table {o.tableNumber} · {format(new Date(o.createdAt), "dd MMM, HH:mm")} · {o.itemCount} item
                          {o.itemCount !== 1 ? "s" : ""}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${
                          STATUS_CHIP[orderStatus] ?? "bg-[var(--orange)]/10 text-[var(--orange)] ring-[var(--orange)]/25"
                        }`}
                      >
                        {statusLabel(o.status)}
                      </span>
                      <span className="text-sm font-semibold text-[var(--gold-dim)]">{formatMoney(o.total)}</span>
                    </div>
                  </div>
                  {expandedOrder === o.id && itemsFailed[o.id] && (
                    <p className="ml-5 mt-1 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-3 py-2 text-xs text-[var(--danger)]">
                      Item details could not be loaded for this order.
                    </p>
                  )}
                  {expandedOrder === o.id && expandedItems[o.id] && (
                    <div className="ml-5 mt-1 rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] p-3">
                      {expandedItems[o.id].map((item) => (
                        <div key={item.id} className="flex items-center justify-between py-1 text-xs">
                          <span className="text-[var(--text)]">
                            <span className="text-[var(--text-muted)]">{item.quantity}×</span> {item.itemName}
                          </span>
                          <span className="text-[var(--gold-dim)]">{formatMoney(item.subtotal)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right sidebar */}
        <aside className="space-y-4">
          {/* Favorite items */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow)]">
            <h3 className="font-display text-base font-medium text-[var(--text)]">Frequently Ordered</h3>
            {favoriteItems.length === 0 ? (
              <p className="mt-3 text-xs text-[var(--text-dim)]">No items ordered yet.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {favoriteItems.map((item, idx) => (
                  <li key={item.name} className="flex items-center gap-3 text-sm">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--gold)]/15 text-[10px] font-bold text-[var(--gold-dim)]">
                      {idx + 1}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[var(--text)]">{item.name}</span>
                    <span className="text-xs text-[var(--text-muted)]">{item.quantity}×</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Notes */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow)]">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-medium text-[var(--text)]">Staff Notes</h3>
              {!editingNotes && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNotes(true);
                    setNotesValue(customer.notes ?? "");
                  }}
                  className="text-xs font-semibold text-[var(--gold-dim)] transition hover:text-[var(--gold)]"
                >
                  Edit
                </button>
              )}
            </div>
            <p className="mt-1 text-[10px] uppercase tracking-wider text-[var(--text-dim)]">
              Internal only — not visible to customers
            </p>
            {editingNotes ? (
              <div className="mt-3">
                <textarea
                  value={notesValue}
                  onChange={(e) => setNotesValue(e.target.value)}
                  rows={4}
                  placeholder="e.g. Prefers less spicy food, usually orders family meal…"
                  className="input-theme w-full resize-none rounded-xl px-3 py-2 text-sm"
                />
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={savingNotes}
                    onClick={() => void saveNotes()}
                    className="btn-primary rounded-lg px-3 py-1.5 text-xs disabled:opacity-50"
                  >
                    {savingNotes ? "Saving…" : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNotes(false);
                      setNotesValue(customer.notes ?? "");
                    }}
                    className="btn-secondary rounded-lg px-3 py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <p className="mt-3 text-sm text-[var(--text)]">
                {customer.notes || (
                  <span className="italic text-[var(--text-dim)]">
                    No notes yet. Click Edit to add internal notes about this customer.
                  </span>
                )}
              </p>
            )}
          </div>

          {/* Contact info */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow)]">
            <h3 className="font-display text-base font-medium text-[var(--text)]">Contact Info</h3>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">Phone</span>
                <span className="text-[var(--text)]">{customer.phone || "—"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">Email</span>
                <span className="text-[var(--text)]">{customer.email || "—"}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">Customer ID</span>
                <span className="font-mono text-[10px] text-[var(--text-dim)]">{customer.id}</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
