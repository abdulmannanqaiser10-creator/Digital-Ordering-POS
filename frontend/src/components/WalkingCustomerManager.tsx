"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ImagePlus, Minus, Plus, Printer, Search, ShoppingBag, Trash2, X } from "lucide-react";
import {
  printCustomerBill,
  printKotReceipt,
  type BillingOptions,
  type ReceiptOrder,
  type ReceiptRestaurant,
} from "@/lib/printReceipt";
import { PrintBillingDialog } from "@/components/PrintBillingDialog";
import { formatMoney, WALKIN_CUSTOMER_LABEL } from "@/lib/utils";
import { toast } from "@/components/ToastProvider";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { apiJson } from "@/lib/api";

type MenuItem = {
  id: string;
  name: string;
  description: string | null;
  price: number;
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

type CartLine = {
  item: MenuItem;
  quantity: number;
};

type CategoriesPayload = {
  categories?: Category[];
};

type SavedWalkInOrder = ReceiptOrder & {
  id?: string;
  restaurant?: ReceiptRestaurant;
};

/** Sentinel for the category chip row — shows every available item. */
const ALL_CATEGORIES = "ALL";

/**
 * Walk-in POS.
 * Order creation happens only on explicit Save. Print KOT / Print Bill never create,
 * duplicate, or sync an order — they only print the already-saved order.
 */
export function WalkingCustomerManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>(ALL_CATEGORIES);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [billingOpen, setBillingOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [savedOrder, setSavedOrder] = useState<SavedWalkInOrder | null>(null);
  /** Snapshot used by the print dialog so confirm always has the saved order (no create). */
  const [printTarget, setPrintTarget] = useState<SavedWalkInOrder | null>(null);
  const [printBusy, setPrintBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<CategoriesPayload>("/api/dashboard/categories");
      setCategories(data.categories ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the menu.");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const filteredByCategory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .filter(
        (cat) =>
          activeCategory === ALL_CATEGORIES ||
          cat.id === activeCategory ||
          cat.name.toLowerCase() === activeCategory.toLowerCase()
      )
      .map((cat) => ({
        id: cat.id,
        name: cat.name,
        items: cat.items
          .filter((item) => item.available)
          .filter(
            (item) =>
              !q ||
              item.name.toLowerCase().includes(q) ||
              (item.description ?? "").toLowerCase().includes(q)
          ),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [categories, search, activeCategory]);

  const categoryChips = useMemo(
    () =>
      categories
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((cat) => ({ id: cat.id, name: cat.name })),
    [categories]
  );

  const filteredCount = useMemo(
    () => filteredByCategory.reduce((sum, cat) => sum + cat.items.length, 0),
    [filteredByCategory]
  );

  const cartTotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.item.price * line.quantity, 0),
    [cart]
  );

  const draftPrintOrder = useMemo(
    () => ({
      orderNumber: savedOrder?.orderNumber ?? "WALK-IN",
      customerName: WALKIN_CUSTOMER_LABEL,
      orderType: "TAKE_AWAY",
      total: savedOrder?.total ?? cartTotal,
      createdAt: savedOrder?.createdAt ?? new Date(),
      items:
        savedOrder?.items ??
        cart.map((line) => ({
          itemName: line.item.name,
          quantity: line.quantity,
          unitPrice: line.item.price,
          subtotal: line.item.price * line.quantity,
        })),
    }),
    [cart, cartTotal, savedOrder]
  );

  const cartCount = useMemo(
    () => cart.reduce((sum, line) => sum + line.quantity, 0),
    [cart]
  );

  function addToCart(item: MenuItem) {
    setSavedOrder(null);
    setCart((prev) => {
      const existing = prev.find((line) => line.item.id === item.id);
      if (existing) {
        return prev.map((line) =>
          line.item.id === item.id ? { ...line, quantity: line.quantity + 1 } : line
        );
      }
      return [...prev, { item, quantity: 1 }];
    });
    toast.success(`${item.name} added to order`);
  }

  function updateQty(itemId: string, delta: number) {
    setSavedOrder(null);
    setCart((prev) =>
      prev
        .map((line) =>
          line.item.id === itemId
            ? { ...line, quantity: Math.max(0, line.quantity + delta) }
            : line
        )
        .filter((line) => line.quantity > 0)
    );
  }

  function removeFromCart(itemId: string) {
    setSavedOrder(null);
    setCart((prev) => prev.filter((line) => line.item.id !== itemId));
  }

  function clearCart() {
    setCart([]);
    setSavedOrder(null);
    toast.success("Current order cleared.");
  }

  /** Create walk-in order once as REPORTED (Reports only — not Kitchen). Never called from print. */
  async function createReportsOrder() {
    return apiJson<{
      order: SavedWalkInOrder;
      restaurant: ReceiptRestaurant;
    }>("/api/dashboard/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        walkingCustomer: true,
        saveToReports: true,
        items: cart.map((line) => ({
          menuItemId: line.item.id,
          quantity: line.quantity,
        })),
      }),
    });
  }

  async function saveOrderOnly() {
    if (cart.length === 0 || checkoutBusy) return;
    if (savedOrder) {
      toast.success(`Order ${savedOrder.orderNumber} is already saved.`);
      return;
    }
    setCheckoutBusy(true);
    try {
      const data = await createReportsOrder();
      setSavedOrder({ ...data.order, restaurant: data.restaurant });
      toast.success(`Order ${data.order.orderNumber} saved to Reports.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the walk-in order.");
    } finally {
      setCheckoutBusy(false);
    }
  }

  /**
   * Save once (if needed), then open billing dialog for print options.
   * Printing itself never POSTs — see printSavedReceipt.
   */
  /** Opens print dialog for an already-saved order only — never creates. */
  function openPrintDialog() {
    if (!savedOrder) {
      toast.error("Save the order first, then print.");
      return;
    }
    setPrintTarget(savedOrder);
    setBillingOpen(true);
    setMobileCartOpen(false);
  }

  /** Print-only: never creates, submits, or syncs an order. */
  async function printSavedReceipt(options: BillingOptions) {
    const order = printTarget ?? savedOrder;
    if (!order || printBusy) {
      toast.error("Save the order before printing.");
      return;
    }
    setPrintBusy(true);
    try {
      const restaurant = order.restaurant;
      await printCustomerBill(order, restaurant, options);
      await printKotReceipt(order, restaurant);
      setBillingOpen(false);
      setPrintTarget(null);
      setCart([]);
      setSavedOrder(null);
      setMobileCartOpen(false);
      toast.success(`Printed bill and KOT for ${order.orderNumber}. Order was not re-created.`);
    } catch {
      toast.error("Printing failed. The order was not changed.");
    } finally {
      setPrintBusy(false);
    }
  }

  if (loading) {
    return <LoadingBlock label="Loading menu…" />;
  }

  if (error && categories.length === 0) {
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
    <div className="space-y-5 pb-20 xl:pb-0">
      <PrintBillingDialog
        open={billingOpen}
        order={draftPrintOrder}
        busy={printBusy || checkoutBusy}
        requireWaiter={false}
        onCancel={() => {
          if (!printBusy && !checkoutBusy) setBillingOpen(false);
        }}
        onConfirm={(options) => void printSavedReceipt(options)}
      />
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--glass-strong)] px-5 py-4 shadow-[var(--shadow)] backdrop-blur-sm">
        <h1 className="font-display text-2xl text-[var(--text)] sm:text-3xl">Walk-in Customer</h1>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter menu by category">
          {[{ id: ALL_CATEGORIES, name: "All" }, ...categoryChips].map((cat) => {
            const selected = cat.id === activeCategory;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setActiveCategory(cat.id)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  selected
                    ? "bg-[var(--gold)] text-[var(--on-gold)] shadow-sm"
                    : "border border-[var(--border-strong)] bg-[var(--gold)]/10 text-[var(--gold-bright)] hover:bg-[var(--gold)]/18"
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>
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

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--text)]">Menu</h2>
              <p className="text-xs text-[var(--text-muted)]">
                {filteredCount} available item{filteredCount === 1 ? "" : "s"}
                {filteredByCategory.length > 0
                  ? ` · ${filteredByCategory.length} categor${filteredByCategory.length === 1 ? "y" : "ies"}`
                  : ""}
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-dim)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search any food or menu item…"
                className="input-theme w-full rounded-xl py-2.5 pl-10 pr-3 text-sm"
              />
            </div>
          </div>

          {filteredByCategory.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] px-4 py-12 text-center">
              <p className="text-sm text-[var(--text-dim)]">
                {search.trim()
                  ? "No menu items match your search."
                  : activeCategory !== ALL_CATEGORIES
                    ? "No available items in this category."
                    : "No available menu items."}
              </p>
              {activeCategory !== ALL_CATEGORIES && !search.trim() ? (
                <button
                  type="button"
                  onClick={() => setActiveCategory(ALL_CATEGORIES)}
                  className="mt-3 rounded-lg border border-[var(--gold)]/45 px-3 py-1.5 text-xs font-semibold text-[var(--gold-bright)] transition hover:bg-[var(--gold)]/10"
                >
                  Show all categories
                </button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-6">
              {filteredByCategory.map((cat) => (
                <section key={cat.id} className="space-y-3">
                  <div className="flex items-end justify-between gap-3 border-b border-[var(--border)] pb-2">
                    <h3 className="font-display text-lg text-[var(--gold-bright)]">{cat.name}</h3>
                    <span className="text-[11px] uppercase tracking-wide text-[var(--text-dim)]">
                      {cat.items.length} item{cat.items.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {cat.items.map((item) => (
                      <article
                        key={`walk-${item.id}`}
                        className="flex h-full flex-col rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3 shadow-[var(--shadow)] transition hover:border-[var(--gold)]/55 hover:shadow-[var(--shadow-md)] sm:p-3.5"
                      >
                        <div className="flex items-start gap-3">
                          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-soft)]">
                            {item.imageUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.imageUrl}
                                alt=""
                                className="h-full w-full object-cover"
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = "none";
                                }}
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center">
                                <ImagePlus className="h-4 w-4 text-[var(--text-dim)]" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <h4
                              className="break-words text-[0.95rem] font-semibold leading-snug text-[var(--text)] [overflow-wrap:anywhere]"
                              title={item.name}
                            >
                              {item.name}
                            </h4>
                            {item.description ? (
                              <p className="mt-1 line-clamp-2 text-xs leading-snug text-[var(--text-muted)]">
                                {item.description}
                              </p>
                            ) : null}
                          </div>
                        </div>
                        <div className="mt-auto flex items-center justify-between gap-3 pt-3">
                          <p className="text-sm font-semibold tabular-nums text-[var(--gold-bright)]">
                            {formatMoney(item.price)}
                          </p>
                          <button
                            type="button"
                            onClick={() => addToCart(item)}
                            aria-label={`Add ${item.name}`}
                            className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg bg-[var(--bg)] px-3 py-2 text-[11px] font-bold uppercase tracking-wide text-[var(--gold-bright)] ring-1 ring-[var(--border)] transition hover:bg-[var(--bg-elevated)] hover:ring-[var(--gold)]/40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </section>

        {mobileCartOpen && (
          <button
            type="button"
            aria-label="Close current order"
            onClick={() => setMobileCartOpen(false)}
            className="fixed inset-0 z-40 bg-black/40 xl:hidden"
          />
        )}
        <aside
          aria-label="Current order"
          className={`hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[var(--shadow-md)] xl:sticky xl:top-24 xl:flex xl:h-[calc(100dvh-7rem)] xl:flex-col xl:overflow-hidden ${
            mobileCartOpen
              ? "max-xl:fixed max-xl:inset-x-3 max-xl:bottom-3 max-xl:z-50 max-xl:flex max-xl:max-h-[80dvh] max-xl:flex-col max-xl:shadow-2xl"
              : ""
          }`}
        >
          <div className="flex shrink-0 items-center gap-3 border-b border-[var(--border)] bg-[var(--glass-strong)] px-4 py-4 sm:px-5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--gold)]/40 bg-[var(--gold)]/10 text-[var(--gold-bright)]">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-medium text-[var(--gold-bright)]">Current Order</h2>
              <p className="text-xs text-[var(--text-muted)]">
                {cart.length === 0
                  ? "Add items from the menu."
                  : savedOrder
                    ? `Saved as ${savedOrder.orderNumber}`
                    : `${cartCount} item${cartCount === 1 ? "" : "s"} · ${cart.length} line${cart.length === 1 ? "" : "s"}`}
              </p>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="shrink-0 rounded-lg border border-[var(--border-strong)] px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--gold-bright)] transition hover:bg-[var(--gold)]/10"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              aria-label="Close current order"
              className="rounded-lg p-2 text-[var(--gold-bright)] hover:bg-[var(--gold)]/10 xl:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 basis-0 overflow-y-auto px-4 py-4 sm:px-5">
            {cart.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border)] px-3 py-10 text-center">
                <p className="text-sm text-[var(--text-dim)]">Cart is empty.</p>
              </div>
            ) : (
              <ul className="space-y-3">
                {cart.map((line) => (
                  <li
                    key={line.item.id}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-soft)]">
                        {line.item.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={line.item.imageUrl}
                            alt=""
                            className="h-full w-full object-cover"
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = "none";
                            }}
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center">
                            <ImagePlus className="h-4 w-4 text-[var(--text-dim)]" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className="break-words text-sm font-medium leading-snug text-[var(--text)]"
                            title={line.item.name}
                          >
                            {line.item.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => removeFromCart(line.item.id)}
                            className="shrink-0 rounded-lg p-1 text-[var(--text-dim)] transition hover:bg-[var(--danger)]/10 hover:text-[var(--danger)]"
                            aria-label={`Remove ${line.item.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <p className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--gold-bright)]">
                          {formatMoney(line.item.price * line.quantity)}
                        </p>
                        <div className="mt-2.5 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => updateQty(line.item.id, -1)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] text-[var(--text)] transition hover:border-[var(--gold)]/40"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[1.75rem] text-center text-sm font-semibold tabular-nums text-[var(--text)]">
                            {line.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateQty(line.item.id, 1)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-soft)] text-[var(--text)] transition hover:border-[var(--gold)]/40"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-auto shrink-0 space-y-2.5 border-t border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-4 sm:px-5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">Subtotal</span>
              <span className="font-display text-xl tabular-nums text-[var(--gold-bright)]">
                {formatMoney(cartTotal)}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Save creates the order once. Print KOT &amp; Bill never creates or syncs — printer only.
            </p>
            <button
              type="button"
              disabled={cart.length === 0 || checkoutBusy || !!savedOrder}
              onClick={() => void saveOrderOnly()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg)] py-2.5 text-sm font-semibold text-[var(--text)] transition hover:border-[var(--gold)]/45 disabled:opacity-50"
            >
              {checkoutBusy
                ? "Saving…"
                : savedOrder
                  ? `Saved · ${savedOrder.orderNumber}`
                  : "Save Order"}
            </button>
            <button
              type="button"
              disabled={!savedOrder || printBusy || checkoutBusy}
              onClick={openPrintDialog}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--bg)] py-3 text-sm font-bold uppercase tracking-wide text-[var(--gold-bright)] ring-1 ring-[var(--border-strong)] transition hover:bg-[var(--bg-elevated)] hover:ring-[var(--gold)]/45 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              {printBusy ? "Printing…" : "Print KOT & Bill"}
            </button>
          </div>
        </aside>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--bg-card)]/95 p-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] backdrop-blur xl:hidden">
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="flex w-full items-center justify-between rounded-xl bg-[var(--gold)] px-4 py-3 text-sm font-semibold text-[var(--on-gold)]"
        >
          <span className="flex items-center gap-2"><ShoppingBag className="h-4 w-4" /> Current Order · {cartCount} item{cartCount === 1 ? "" : "s"}</span>
          <span>{formatMoney(cartTotal)}</span>
        </button>
      </div>
    </div>
  );
}
