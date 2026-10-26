"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Gift, ImagePlus } from "lucide-react";
import { formatMoney } from "@/lib/utils";
import { toast } from "@/components/ToastProvider";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";

type MenuItem = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  costPrice: number | null;
  imageUrl: string | null;
  available: boolean;
  categoryId: string;
};

type Category = {
  id: string;
  name: string;
  sortOrder: number;
  items: MenuItem[];
};

type CategoriesPayload = {
  categories?: Category[];
};

type LoyaltyReward = {
  id: string;
  name: string;
  description: string | null;
  pointsCost: number;
};

const emptyItem = {
  name: "",
  description: "",
  price: "",
  costPrice: "",
  imageUrl: "",
  categoryId: "",
};

export function MenuManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [rewards, setRewards] = useState<LoyaltyReward[]>([]);
  const [itemForm, setItemForm] = useState(emptyItem);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rewardsLoading, setRewardsLoading] = useState(true);
  const [rewardsError, setRewardsError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<MenuItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [catToEdit, setCatToEdit] = useState<Category | null>(null);
  const [catEditName, setCatEditName] = useState("");
  const [catToDel, setCatToDel] = useState<Category | null>(null);
  const [catBusy, setCatBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<CategoriesPayload>("/api/dashboard/categories");
      if (!Array.isArray(data.categories)) {
        throw new Error("The menu response did not include its category list.");
      }
      const cats = data.categories;
      setCategories(cats);
      setError(null);
      setItemForm((f) =>
        f.categoryId || !cats[0] ? f : { ...f, categoryId: cats[0].id }
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load menu.");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, []);

  const loadRewards = useCallback(async () => {
    try {
      const data = await apiJson<{ rewards: LoyaltyReward[] }>("/api/dashboard/rewards?catalog=1", {
        cache: "no-store",
      });
      if (!Array.isArray(data.rewards)) {
        throw new Error("The rewards response did not include its catalog.");
      }
      setRewards(data.rewards);
      setRewardsError(null);
    } catch (e) {
      setRewardsError(e instanceof Error ? e.message : "Could not load available rewards.");
    } finally {
      setRewardsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void loadRewards();
    };
    const timer = window.setTimeout(() => void loadRewards(), 0);
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [loadRewards]);

  async function renameCategory() {
    if (!catToEdit || !catEditName.trim() || catBusy) return;
    setCatBusy(true);
    try {
      await apiJson("/api/dashboard/categories", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: catToEdit.id, name: catEditName.trim() }),
      });
      toast.success("Category renamed.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not rename the category.");
    } finally {
      setCatBusy(false);
      setCatToEdit(null);
    }
  }

  async function deleteCategory(id: string) {
    if (catBusy) return;
    setCatBusy(true);
    try {
      await apiJson(`/api/dashboard/categories?id=${id}`, { method: "DELETE" });
      toast.success("Category deleted.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not delete the category.");
    } finally {
      setCatBusy(false);
      setCatToDel(null);
    }
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    const payload = {
      name: itemForm.name.trim(),
      description: itemForm.description.trim() || null,
      price: Number(itemForm.price),
      costPrice: itemForm.costPrice.trim() === "" ? null : Number(itemForm.costPrice),
      imageUrl: itemForm.imageUrl.trim() || null,
      categoryId: itemForm.categoryId,
      available: true,
    };

    setSaving(true);
    try {
      if (editingItem) {
        await apiJson("/api/dashboard/items", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editingItem.id, ...payload }),
        });
        setEditingItem(null);
        toast.success("Item updated.");
      } else {
        await apiJson("/api/dashboard/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        toast.success("Item created.");
      }

      setItemForm((f) => ({ ...emptyItem, categoryId: f.categoryId }));
      await load();
    } catch (e2) {
      toast.error(e2 instanceof ApiError ? e2.message : "Could not save the item.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleAvailable(item: MenuItem) {
    if (togglingId) return;
    setTogglingId(item.id);
    try {
      await apiJson("/api/dashboard/items", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, available: !item.available }),
      });
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update availability.");
    } finally {
      setTogglingId(null);
    }
  }

  async function deleteItem(id: string) {
    if (deleting) return;
    setDeleting(true);
    try {
      await apiJson(`/api/dashboard/items?id=${id}`, { method: "DELETE" });
      toast.success("Item deleted.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not delete the item.");
    } finally {
      setDeleting(false);
      setItemToDelete(null);
    }
  }

  function startEdit(item: MenuItem) {
    setEditingItem(item);
    setItemForm({
      name: item.name,
      description: item.description ?? "",
      price: String(item.price),
      costPrice: item.costPrice != null ? String(item.costPrice) : "",
      imageUrl: item.imageUrl ?? "",
      categoryId: item.categoryId,
    });
    setTimeout(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  }

  async function onImageFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploading) return;

    setUploading(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const data = await apiJson<{ url?: string }>("/api/dashboard/upload", {
        method: "POST",
        body,
      });
      if (!data.url) {
        toast.error("Image upload failed.");
        return;
      }
      setItemForm((f) => ({ ...f, imageUrl: data.url as string }));
      toast.success("Image uploaded.");
    } catch (e2) {
      toast.error(e2 instanceof ApiError ? e2.message : "Image upload failed.");
    } finally {
      setUploading(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading menu…" />;

  if (error && categories.length === 0) {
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

  const allItems = categories.flatMap((cat) => cat.items);

  return (
    <div className="space-y-8">
      {/* Delete confirmation modal */}
      {itemToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm max-h-[85vh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text)] shadow-2xl shadow-black/50">
            {/* Red warning banner */}
            <div className="flex items-center gap-3 bg-[var(--danger)]/[0.06] px-5 py-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--danger)]/[0.12]">
                <svg className="h-5 w-5 text-[var(--danger)]" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                </svg>
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text)]">Delete Menu Item</p>
                <p className="text-xs text-[var(--text-muted)]">This action cannot be undone</p>
              </div>
            </div>
            {/* Item details */}
            <div className="px-5 py-4">
              <p className="text-sm text-[var(--text)]">
                Are you sure you want to delete{" "}
                <span className="font-semibold text-[var(--text)]">{itemToDelete.name}</span> from the menu?
              </p>
              <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-muted)]">Price</span>
                  <span className="font-semibold text-[var(--gold-dim)]">{formatMoney(itemToDelete.price)}</span>
                </div>
                <div className="mt-1.5 flex items-center justify-between">
                  <span className="text-[var(--text-muted)]">Status</span>
                  <span className={itemToDelete.available ? "text-[var(--success)]" : "text-[var(--danger)]"}>
                    {itemToDelete.available ? "Available" : "Unavailable"}
                  </span>
                </div>
              </div>
            </div>
            {/* Actions */}
            <div className="flex gap-3 border-t border-[var(--border)] px-5 py-4">
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => deleteItem(itemToDelete.id)}
                className="flex-1 rounded-xl bg-[var(--danger)] py-2.5 text-sm font-semibold text-[var(--text)] transition hover:brightness-110 disabled:opacity-50"
              >
                {deleting ? (
                  <span className="flex items-center justify-center gap-2">
                    <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Deleting…
                  </span>
                ) : (
                  "Delete Item"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Category rename modal */}
      {catToEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm max-h-[85vh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 text-[var(--text)] shadow-2xl shadow-black/50">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--gold-dim)]">Rename Category</p>
            <h3 className="mt-3 text-lg font-semibold text-[var(--text)]">{catToEdit.name}</h3>
            <input
              autoFocus
              value={catEditName}
              onChange={(e) => setCatEditName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); renameCategory(); } }}
              className="input-theme mt-4 w-full rounded-xl px-3 py-2.5 text-sm"
            />
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => setCatToEdit(null)}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={catBusy || !catEditName.trim()}
                onClick={renameCategory}
                className="btn-primary flex-1"
              >
                {catBusy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Category delete modal */}
      {catToDel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm max-h-[85vh] overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text)] shadow-2xl shadow-black/50">
            <div className="flex items-center gap-3 bg-[var(--danger)]/[0.06] px-5 py-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--danger)]/[0.12]">
                <svg className="h-5 w-5 text-[var(--danger)]" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                </svg>
              </div>
              <div>
                <p className="text-sm font-semibold text-[var(--text)]">Delete Category</p>
                <p className="text-xs text-[var(--text-muted)]">This will also remove all items inside</p>
              </div>
            </div>
            <div className="px-5 py-4">
              <p className="text-sm text-[var(--text)]">
                Are you sure you want to delete{" "}
                <span className="font-semibold text-[var(--text)]">{catToDel.name}</span> and its{" "}
                <span className="font-medium text-[var(--text)]">{catToDel.items.length}</span> item{catToDel.items.length !== 1 ? "s" : ""}?
              </p>
            </div>
            <div className="flex gap-3 border-t border-[var(--border)] px-5 py-4">
              <button
                type="button"
                onClick={() => setCatToDel(null)}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={catBusy}
                onClick={() => deleteCategory(catToDel.id)}
                className="flex-1 rounded-xl bg-[var(--danger)] py-2.5 text-sm font-semibold text-[var(--text)] transition hover:brightness-110 disabled:opacity-50"
              >
                {catBusy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text)]">Menu</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Manage menu items. Changes appear on the customer menu automatically.
          Unavailable items are hidden from customers. Use Categories in the sidebar to organize groups.
        </p>
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-4 sm:px-5">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--gold)]/10 text-[var(--gold-dim)]">
              <Gift className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-lg font-semibold text-[var(--text)]">Available Rewards</h2>
              <p className="text-xs text-[var(--text-muted)]">Active rewards from Rewards &amp; Loyalty</p>
            </div>
          </div>
          {!rewardsLoading && !rewardsError && (
            <span className="rounded-full bg-[var(--bg-soft)] px-3 py-1 text-xs font-semibold tabular-nums text-[var(--text-muted)]">
              {rewards.length} available
            </span>
          )}
        </div>
        {rewardsLoading ? (
          <p className="px-5 py-6 text-sm text-[var(--text-muted)]">Loading rewards…</p>
        ) : rewardsError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <p role="alert" className="text-sm text-[var(--danger)]">{rewardsError}</p>
            <button type="button" onClick={() => void loadRewards()} className="btn-secondary px-3 py-1.5 text-xs">
              Retry
            </button>
          </div>
        ) : rewards.length === 0 ? (
          <p className="px-5 py-6 text-sm text-[var(--text-muted)]">No active rewards have been added yet.</p>
        ) : (
          <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {rewards.map((reward) => (
              <li key={reward.id} className="flex min-w-0 items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3">
                <Gift className="mt-0.5 h-4 w-4 shrink-0 text-[var(--gold-dim)]" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-[var(--text)]">{reward.name}</p>
                  {reward.description && <p className="mt-1 line-clamp-2 text-xs text-[var(--text-muted)]">{reward.description}</p>}
                </div>
                <span className="shrink-0 rounded-full bg-[var(--gold)]/10 px-2 py-1 text-xs font-semibold tabular-nums text-[var(--gold-dim)]">
                  {reward.pointsCost.toLocaleString()} pts
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error && (
        <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      {/* Item form */}
      <section
        ref={formRef}
        className={`rounded-2xl border p-5 transition-colors duration-300 ${
          editingItem ? "border-[var(--gold)]/40" : "border-[var(--border)]"
        } bg-[var(--bg-card)]`}
      >
        {editingItem && (
          <div className="mb-3 flex items-center justify-between rounded-xl border border-[var(--gold)]/30 bg-[var(--gold)]/10 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--gold)]/20 text-[10px] font-bold text-[var(--gold-dim)]">✎</span>
              <span className="text-sm text-[var(--gold-dim)]">
                Editing <span className="font-semibold text-[var(--text)]">{editingItem.name}</span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => { setEditingItem(null); setItemForm((f) => ({ ...emptyItem, categoryId: f.categoryId })); }}
              className="rounded-lg border border-[var(--gold)]/30 px-2.5 py-1 text-xs font-medium text-[var(--gold-dim)] transition hover:bg-[var(--gold)]/10"
            >
              Cancel edit
            </button>
          </div>
        )}
        <h2 className="font-medium text-[var(--text)]">
          {editingItem ? "Edit item" : "Add menu item"}
        </h2>
        <form onSubmit={saveItem} className="mt-4 grid gap-3 sm:grid-cols-2">
          <input
            required
            value={itemForm.name}
            onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
            placeholder="Name"
            className="input-theme rounded-xl px-3 py-2 text-sm"
          />
          <input
            required
            type="number"
            step="0.01"
            min="0.01"
            value={itemForm.price}
            onChange={(e) => setItemForm({ ...itemForm, price: e.target.value })}
            placeholder="Price"
            className="input-theme rounded-xl px-3 py-2 text-sm"
          />
          <input
            type="number"
            step="0.01"
            min="0"
            value={itemForm.costPrice}
            onChange={(e) => setItemForm({ ...itemForm, costPrice: e.target.value })}
            placeholder="Unit cost (for profit reports, optional)"
            className="input-theme rounded-xl px-3 py-2 text-sm"
          />
          <select
            required
            value={itemForm.categoryId}
            onChange={(e) => setItemForm({ ...itemForm, categoryId: e.target.value })}
            className="input-theme rounded-xl px-3 py-2 text-sm"
          >
            <option value="">Select category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            value={itemForm.imageUrl}
            onChange={(e) => setItemForm({ ...itemForm, imageUrl: e.target.value })}
            placeholder="Image URL (or upload below)"
            className="input-theme rounded-xl px-3 py-2 text-sm"
          />
          <div className="sm:col-span-2 flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-[var(--gold)]/40 bg-[var(--bg-soft)] p-3">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)]">
              {itemForm.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={itemForm.imageUrl} alt="Preview" className="h-full w-full object-cover" />
              ) : (
                <ImagePlus className="h-7 w-7 text-[var(--text-muted)]" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[var(--text)]">Dish image</p>
              <p className="mt-0.5 text-xs text-[var(--text-muted)]">JPG, PNG, WEBP, or GIF · max 2MB</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={onImageFileChange}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="rounded-lg border border-[var(--gold)]/50 bg-[var(--gold)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--gold-dim)] disabled:opacity-50"
                >
                  {uploading ? "Uploading…" : "Choose image from file"}
                </button>
                {itemForm.imageUrl && (
                  <button
                    type="button"
                    onClick={() => setItemForm((f) => ({ ...f, imageUrl: "" }))}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg-card)] px-3 py-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    Remove image
                  </button>
                )}
              </div>
            </div>
          </div>
          <textarea
            value={itemForm.description}
            onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
            placeholder="Description"
            rows={2}
            className="input-theme sm:col-span-2 rounded-xl px-3 py-2 text-sm"
          />
          <div className="sm:col-span-2 flex gap-2">
            <button
              type="submit"
              disabled={uploading || saving}
              className="btn-primary"
            >
              {saving ? "Saving…" : editingItem ? "Save changes" : "Create item"}
            </button>
            {editingItem && (
              <button
                type="button"
                onClick={() => {
                  setEditingItem(null);
                  setItemForm((f) => ({ ...emptyItem, categoryId: f.categoryId }));
                }}
                className="btn-secondary"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Items list — flat list (categories managed on Categories page) */}
      <section className="space-y-2">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          All menu items
        </h2>
        {allItems.length === 0 ? (
          <EmptyBlock
            title="No menu items yet"
            hint="Add your first product using the form above. It will appear on the customer menu automatically."
          />
        ) : (
          allItems.map((item) => (
            <div
              key={item.id}
              className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-[var(--bg-card)] px-4 py-3 transition-all duration-200 ${
                editingItem?.id === item.id
                  ? "border-[var(--gold)]/50 bg-[var(--gold)]/[0.04] shadow-[0_0_15px_rgba(198,161,91,0.08)]"
                  : "border-[var(--border)]"
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)]">
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center">
                      <ImagePlus className="h-4 w-4 text-[var(--text-dim)]" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-medium text-[var(--text)]">
                    {item.name}{" "}
                    <span className="text-[var(--text-muted)]">· {formatMoney(item.price)}</span>
                  </p>
                  <p className="text-xs text-[var(--text-dim)]">
                    {item.available ? "Available" : "Unavailable"}
                    {item.description ? ` · ${item.description}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  disabled={togglingId !== null}
                  onClick={() => toggleAvailable(item)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] px-2.5 py-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text)] disabled:opacity-50"
                >
                  {togglingId === item.id ? "…" : item.available ? "Disable" : "Enable"}
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(item)}
                  className="rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] px-2.5 py-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text)]"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => setItemToDelete(item)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-2.5 py-1.5 text-[var(--danger)] transition hover:bg-[var(--danger)]/[0.12]"
                >
                  Delete
                </button>
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
