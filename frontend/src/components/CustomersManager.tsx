"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { format } from "date-fns";
import { formatMoney } from "@/lib/utils";
import { ApiError, apiJson } from "@/lib/api";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { toast } from "@/components/ToastProvider";

type CustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  createdAt: string;
  orderCount: number;
  totalSpent: number;
  avgOrderValue: number;
  lastOrderAt: string | null;
  firstOrderAt: string | null;
  segment: string;
};

type SegmentCounts = {
  all: number;
  NEW: number;
  REGULAR: number;
  VIP: number;
  INACTIVE: number;
};

const emptyForm = { name: "", phone: "", email: "", notes: "" };

const SEGMENT_STYLES: Record<string, { label: string; color: string; bg: string }> = {
  NEW: { label: "New", color: "text-[var(--info)]", bg: "bg-[var(--info)]/10" },
  REGULAR: { label: "Regular", color: "text-[var(--success)]", bg: "bg-[var(--success)]/10" },
  VIP: { label: "VIP", color: "text-[var(--gold-dim)]", bg: "bg-[var(--gold)]/15" },
  INACTIVE: { label: "Inactive", color: "text-[var(--danger)]", bg: "bg-[var(--danger)]/10" },
};

export function CustomersManager() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [segments, setSegments] = useState<SegmentCounts | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const [search, setSearch] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CustomerRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const formRef = useRef<HTMLElement>(null);
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (segmentFilter) params.set("segment", segmentFilter);
    params.set("sort", sortBy);
    params.set("order", sortOrder);
    params.set("page", String(page));
    params.set("limit", "20");

    try {
      const data = await apiJson<{
        customers?: CustomerRow[];
        segments?: SegmentCounts | null;
        pagination?: { totalPages?: number };
      }>(`/api/dashboard/customers?${params.toString()}`, { cache: "no-store" });
      setCustomers(data.customers ?? []);
      setSegments(data.segments ?? null);
      setTotalPages(data.pagination?.totalPages ?? 1);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load customers.");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [search, segmentFilter, sortBy, sortOrder, page]);

  useEffect(() => {
    const timer = setTimeout(() => load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => setPage(1), 0);
    return () => clearTimeout(timer);
  }, [search, segmentFilter, sortBy, sortOrder]);

  function retryLoad() {
    setRetrying(true);
    void load();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const name = form.name.trim();
    if (!name) {
      setFormError("Customer name is required.");
      return;
    }
    const email = form.email.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setFormError("That email address does not look valid.");
      return;
    }
    setFormError(null);
    setSaving(true);
    const payload = {
      name,
      phone: form.phone.trim() || null,
      email: email || null,
      notes: form.notes.trim() || null,
    };
    try {
      await apiJson("/api/dashboard/customers", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? { id: editing.id, ...payload } : payload),
      });
      toast.success(editing ? "Customer updated." : "Customer added.");
      setEditing(null);
      setForm(emptyForm);
      setFormOpen(false);
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not save this customer.");
    } finally {
      setSaving(false);
    }
  }

  async function syncFromOrders() {
    if (busy) return;
    setBusy(true);
    try {
      const data = await apiJson<{ synced?: { created?: number; linked?: number } }>(
        "/api/dashboard/customers",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "sync" }),
        }
      );
      toast.success(
        `Synced from orders — created ${data.synced?.created ?? 0} customers, linked ${data.synced?.linked ?? 0} orders.`
      );
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not sync customers from orders.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteCustomer() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await apiJson(`/api/dashboard/customers?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: "DELETE",
      });
      toast.success("Customer deleted.");
      load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not delete this customer.");
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  }

  function startEdit(c: CustomerRow) {
    setEditing(c);
    setForm({
      name: c.name,
      phone: c.phone ?? "",
      email: c.email ?? "",
      notes: c.notes ?? "",
    });
    setFormError(null);
    if (window.matchMedia("(max-width: 1023px)").matches) setFormOpen(true);
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  if (loading) {
    return <LoadingBlock label="Loading customers…" />;
  }

  if (error && customers.length === 0) {
    return <ErrorBlock message={error} onRetry={retryLoad} retrying={retrying} />;
  }

  return (
    <div className="space-y-6">
      {/* Delete confirmation modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] shadow-2xl">
            <div className="flex items-center gap-3 bg-[var(--danger)]/10 px-5 py-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--danger)]/15">
                <svg className="h-5 w-5 text-[var(--danger)]" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                </svg>
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text)]">Delete Customer</p>
                <p className="text-xs text-[var(--text-muted)]">This action cannot be undone</p>
              </div>
            </div>
            <div className="px-5 py-4">
              <p className="text-sm text-[var(--text-muted)]">
                Are you sure you want to delete{" "}
                <span className="font-semibold text-[var(--text)]">{deleteTarget.name}</span>?
                Their order history will remain intact.
              </p>
            </div>
            <div className="flex gap-3 border-t border-[var(--border)] px-5 py-4">
              <button type="button" onClick={() => setDeleteTarget(null)} className="btn-secondary flex-1 rounded-xl py-2.5 text-sm font-medium disabled:opacity-50">
                Cancel
              </button>
              <button type="button" disabled={deleting} onClick={deleteCustomer} className="flex-1 rounded-xl bg-[var(--danger)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50">
                {deleting ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text)]">Customers</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Manage your customer relationships, track orders and spending.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setForm(emptyForm);
              setFormError(null);
              setFormOpen(true);
            }}
            className="btn-primary rounded-xl px-4 py-2 text-sm font-semibold lg:hidden"
          >
            Add customer
          </button>
          <button
            type="button"
            onClick={syncFromOrders}
            disabled={busy}
            className="rounded-xl border border-[var(--gold)]/40 bg-[var(--gold)]/10 px-4 py-2 text-sm font-semibold text-[var(--gold-dim)] transition hover:bg-[var(--gold)]/15 disabled:opacity-50"
          >
            {busy ? "Working…" : "Sync from orders"}
          </button>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[340px_1fr]">
        <div
          className={`min-w-0 ${formOpen ? "fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-3" : "hidden"} lg:static lg:z-auto lg:block lg:self-stretch lg:bg-transparent lg:p-0`}
          onClick={() => {
            if (!saving) setFormOpen(false);
          }}
        >
          {/* Desktop uses a sticky side panel; smaller screens use a stationary modal. */}
          <section
            ref={formRef}
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[calc(100dvh-1.5rem)] min-h-0 w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] shadow-[var(--shadow)] lg:sticky lg:top-20 lg:max-h-[calc(100dvh-5rem)]"
            aria-label={editing ? "Edit customer" : "Add customer"}
            aria-modal={formOpen ? "true" : undefined}
            role={formOpen ? "dialog" : undefined}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--border)] px-5 pb-3 pt-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--text)]">
                  {editing ? "Edit customer" : "Add customer"}
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-dim)]">
                  {editing ? `Updating ${editing.name}` : "Only the name is required."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!saving) setFormOpen(false);
                }}
                disabled={saving}
                aria-label="Close customer form"
                className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-soft)] lg:hidden"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
              <label className="block">
                <span className="mb-1 block text-xs text-[var(--text-muted)]">Full name *</span>
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Ayesha Khan"
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[var(--text-muted)]">Phone</span>
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="03xx xxxxxxx"
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[var(--text-muted)]">Email</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="name@example.com"
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs text-[var(--text-muted)]">Notes</span>
                <textarea
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Preferences, allergies…"
                  className="input-theme w-full resize-y rounded-xl px-3 py-2 text-sm"
                />
              </label>
              {formError && (
                <p className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]">
                  {formError}
                </p>
              )}
            </div>
            <div className="flex shrink-0 gap-2 border-t border-[var(--border)] px-5 py-4">
              <button
                type="submit"
                disabled={saving || busy || !form.name.trim()}
                className="btn-primary flex-1 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50"
              >
                {saving ? "Saving…" : editing ? "Save changes" : "Add customer"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(null);
                  setForm(emptyForm);
                  setFormError(null);
                  setFormOpen(false);
                }}
                disabled={saving}
                className="btn-secondary rounded-xl px-4 py-2 text-sm disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </form>
          </section>
        </div>

        {/* Customer list */}
        <section className="min-w-0 space-y-3">
          {error && customers.length > 0 && (
            <p className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 py-2 text-xs text-[var(--danger)]">
              {error} Showing the last results that loaded successfully.
              <button type="button" onClick={retryLoad} disabled={retrying} className="font-semibold underline disabled:opacity-60">
                {retrying ? "Retrying…" : "Retry now"}
              </button>
            </p>
          )}
          {/* Search + sort */}
          <div className="flex flex-wrap gap-2">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, phone, or email…"
              aria-label="Search customers"
              className="input-theme min-w-[200px] flex-1 rounded-xl px-3 py-2 text-sm"
            />
            <select
              value={`${sortBy}-${sortOrder}`}
              onChange={(e) => {
                const [s, o] = e.target.value.split("-");
                setSortBy(s);
                setSortOrder(o as "asc" | "desc");
              }}
              aria-label="Sort customers"
              className="input-theme rounded-xl px-3 py-2 text-sm"
            >
              <option value="createdAt-desc">Newest first</option>
              <option value="createdAt-asc">Oldest first</option>
              <option value="name-asc">Name A-Z</option>
              <option value="name-desc">Name Z-A</option>
              <option value="totalSpent-desc">Highest spending</option>
              <option value="totalSpent-asc">Lowest spending</option>
              <option value="orderCount-desc">Most orders</option>
              <option value="orderCount-asc">Least orders</option>
            </select>
          </div>

          {/* Segment tabs */}
          {segments && (
            <div className="flex flex-wrap gap-1.5">
              {([
                { key: "", label: "All", count: segments.all },
                { key: "NEW", label: "New", count: segments.NEW },
                { key: "REGULAR", label: "Regular", count: segments.REGULAR },
                { key: "VIP", label: "VIP", count: segments.VIP },
                { key: "INACTIVE", label: "Inactive", count: segments.INACTIVE },
              ]).map((s) => (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setSegmentFilter(s.key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    segmentFilter === s.key
                      ? s.key && SEGMENT_STYLES[s.key]
                        ? `${SEGMENT_STYLES[s.key].bg} ${SEGMENT_STYLES[s.key].color}`
                        : "bg-[var(--gold)]/15 text-[var(--gold-dim)]"
                      : "border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--gold)]/40 hover:text-[var(--gold-dim)]"
                  }`}
                >
                  {s.label} ({s.count})
                </button>
              ))}
            </div>
          )}

          {/* Customer rows */}
          {customers.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-10 text-center text-sm text-[var(--text-dim)]">
              No customers match this view. Add one with the form, or use “Sync from orders” to import names already on your orders.
            </div>
          )}
          <div className="space-y-2">
            {customers.map((c) => {
              const seg = SEGMENT_STYLES[c.segment] ?? SEGMENT_STYLES.NEW;
              return (
                <div
                  key={c.id}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 shadow-[var(--shadow)] transition hover:border-[var(--gold)]/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--gold)]/15 text-sm font-bold text-[var(--gold-dim)]">
                        {c.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Link href={`/dashboard/customers/${c.id}`} className="font-medium text-[var(--text)] transition hover:text-[var(--gold-dim)]">
                            {c.name}
                          </Link>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${seg.bg} ${seg.color}`}>
                            {seg.label}
                          </span>
                        </div>
                        <p className="truncate text-xs text-[var(--text-dim)]">
                          {[c.phone, c.email].filter(Boolean).join(" · ") || "No contact info"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4 text-xs text-[var(--text-muted)]">
                      <div className="text-right">
                        <p className="font-semibold text-[var(--text)]">{c.orderCount}</p>
                        <p className="text-[var(--text-dim)]">orders</p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-[var(--gold-dim)]">{formatMoney(c.totalSpent)}</p>
                        <p className="text-[var(--text-dim)]">spent</p>
                      </div>
                      <div className="hidden text-right sm:block">
                        <p className="text-[var(--text)]">
                          {c.lastOrderAt ? format(new Date(c.lastOrderAt), "dd MMM") : "—"}
                        </p>
                        <p className="text-[var(--text-dim)]">last order</p>
                      </div>
                      <div className="flex gap-2">
                        <Link
                          href={`/dashboard/customers/${c.id}`}
                          className="rounded-lg bg-[var(--gold)]/10 px-2.5 py-1.5 text-[var(--gold-dim)] ring-1 ring-[var(--gold)]/25 transition hover:bg-[var(--gold)]/15"
                        >
                          View
                        </Link>
                        <button
                          type="button"
                          onClick={() => startEdit(c)}
                          className="btn-secondary rounded-lg px-2.5 py-1.5 text-xs"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          className="rounded-lg bg-[var(--danger)]/10 px-2.5 py-1.5 text-[var(--danger)] ring-1 ring-[var(--danger)]/25 transition hover:bg-[var(--danger)]/15"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="btn-secondary rounded-lg px-3 py-1.5 text-xs disabled:opacity-30"
              >
                Previous
              </button>
              <span className="text-xs text-[var(--text-muted)]">
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="btn-secondary rounded-lg px-3 py-1.5 text-xs disabled:opacity-30"
              >
                Next
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
