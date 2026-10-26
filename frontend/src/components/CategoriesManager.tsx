"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Tags, Trash2, X } from "lucide-react";
import { toast } from "@/components/ToastProvider";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";

type Category = {
  id: string;
  name: string;
  sortOrder: number;
  itemCount: number;
};

type CategoriesPayload = {
  categories?: { id: string; name: string; sortOrder: number; items?: unknown[] }[];
};

export function CategoriesManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<CategoriesPayload>("/api/dashboard/categories");
      const cats = data.categories ?? [];
      setCategories(
        cats.map((c) => ({
          id: c.id,
          name: c.name,
          sortOrder: c.sortOrder,
          itemCount: c.items?.length ?? 0,
        }))
      );
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load categories.");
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

  async function createCategory(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      await apiJson("/api/dashboard/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      setNewName("");
      toast.success("Category created.");
      await load();
    } catch (e2) {
      toast.error(e2 instanceof ApiError ? e2.message : "Could not create the category.");
    } finally {
      setBusy(false);
    }
  }

  async function saveRename(id: string) {
    const name = editingName.trim();
    if (!name) {
      toast.error("Category name cannot be empty.");
      return;
    }
    setBusy(true);
    try {
      await apiJson("/api/dashboard/categories", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, name }),
      });
      toast.success("Category renamed.");
      setEditingId(null);
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not rename the category.");
    } finally {
      setBusy(false);
    }
  }

  async function removeCategory(id: string, name: string) {
    if (!confirm(`Delete "${name}" and all of its menu items? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await apiJson(`/api/dashboard/categories?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      toast.success("Category deleted.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not delete the category.");
    } finally {
      setBusy(false);
    }
  }

  async function move(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= categories.length || busy) return;
    const next = [...categories];
    const a = next[index];
    const b = next[target];
    setBusy(true);
    try {
      await Promise.all([
        apiJson("/api/dashboard/categories", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: a.id, sortOrder: b.sortOrder }),
        }),
        apiJson("/api/dashboard/categories", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: b.id, sortOrder: a.sortOrder }),
        }),
      ]);
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not reorder categories.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading categories…" />;

  if (error && categories.length === 0) {
    return <ErrorBlock message={error} onRetry={() => { setRetrying(true); load(); }} retrying={retrying} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl text-[var(--text)] sm:text-3xl">Categories</h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Organise your menu. The order here controls how categories appear on the customer menu.
          </p>
        </div>
        <span className="flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-card)] px-3 py-1 text-xs font-semibold text-[var(--gold-dim)]">
          <Tags className="h-3.5 w-3.5" />
          {categories.length} categor{categories.length === 1 ? "y" : "ies"}
        </span>
      </div>

      {error && (
        <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      <form
        onSubmit={createCategory}
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4"
      >
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          maxLength={80}
          required
          placeholder="New category name"
          aria-label="New category name"
          className="input-theme min-w-[220px] flex-1 rounded-xl px-3 py-2 text-sm"
        />
        <button type="submit" disabled={busy || !newName.trim()} className="btn-primary">
          <Plus className="h-4 w-4" />
          Add category
        </button>
      </form>

      {categories.length === 0 ? (
        <EmptyBlock
          title="No categories yet"
          hint="Create a category above, then add products to it from the Menu section."
        />
      ) : (
        <div className="space-y-2">
          {categories.map((c, i) => (
            <div
              key={c.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] px-4 py-3 shadow-[var(--shadow)]"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--bg-soft)] text-xs font-semibold text-[var(--text-muted)]">
                  {i + 1}
                </span>
                {editingId === c.id ? (
                  <input
                    autoFocus
                    value={editingName}
                    onChange={(e) => setEditingName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void saveRename(c.id);
                      }
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    maxLength={80}
                    aria-label="Category name"
                    className="input-theme min-w-[160px] flex-1 rounded-lg px-2 py-1.5 text-sm"
                  />
                ) : (
                  <p className="truncate font-medium text-[var(--text)]">{c.name}</p>
                )}
                <span className="shrink-0 rounded-full bg-[var(--bg-soft)] px-2 py-0.5 text-[11px] text-[var(--text-muted)]">
                  {c.itemCount} {c.itemCount === 1 ? "item" : "items"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="flex gap-1">
                  <button
                    type="button"
                    disabled={i === 0 || busy}
                    onClick={() => move(i, -1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-muted)] transition hover:border-[var(--gold)]/50 hover:text-[var(--gold-dim)] disabled:opacity-30"
                    title="Move up"
                    aria-label={`Move ${c.name} up`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={i === categories.length - 1 || busy}
                    onClick={() => move(i, 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-muted)] transition hover:border-[var(--gold)]/50 hover:text-[var(--gold-dim)] disabled:opacity-30"
                    title="Move down"
                    aria-label={`Move ${c.name} down`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                </div>
                {editingId === c.id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => saveRename(c.id)}
                      disabled={busy}
                      className="rounded-xl bg-[var(--gold)] px-2.5 py-1.5 text-xs font-semibold text-[var(--bg-elevated)] transition hover:brightness-105 disabled:opacity-50"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(c.id);
                      setEditingName(c.name);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs text-[var(--text-muted)] transition hover:border-[var(--gold)]/50 hover:text-[var(--gold-dim)]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeCategory(c.id, c.name)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-2.5 py-1.5 text-[var(--danger)] transition hover:bg-[var(--danger)]/[0.12] disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
