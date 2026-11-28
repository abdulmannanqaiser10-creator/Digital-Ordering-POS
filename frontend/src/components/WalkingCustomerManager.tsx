"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ImagePlus, Minus, Plus, Printer, Search, ShoppingBag, Trash2, X } from "lucide-react";
import { printOrderReceipt, type BillingOptions, type ReceiptRestaurant } from "@/lib/printReceipt";
import { PrintBillingDialog, type PrintWaiterOption } from "@/components/PrintBillingDialog";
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

type WaiterPayload = {
  waiters?: (PrintWaiterOption & { active?: boolean })[];
};

/** Sentinel for the category chip row — shows every available item. */
const ALL_CATEGORIES = "ALL";

/** Dedicated walk-in customer POS — printing also saves the order to Reports. */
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
  const [waiters, setWaiters] = useState<PrintWaiterOption[]>([]);
  const [waitersLoading, setWaitersLoading] = useState(true);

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

  // The print dialog needs real waiter records; an empty list blocks printing by design.
  const loadWaiters = useCallback(async () => {
    try {
      const data = await apiJson<WaiterPayload>("/api/dashboard/waiters?range=all");
      setWaiters(
        (data.waiters ?? [])
          .filter((waiter) => waiter.active !== false)
          .map((waiter) => ({ id: waiter.id, name: waiter.name }))
      );
    } catch {
      setWaiters([]);
    } finally {
      setWaitersLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      load();
      loadWaiters();
    }, 0);
    return () => clearTimeout(timer);
  }, [load, loadWaiters]);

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
      orderNumber: "WALK-IN",
      customerName: WALKIN_CUSTOMER_LABEL,
      orderType: "TAKE_AWAY",
      total: cartTotal,
      createdAt: new Date(),
      items: cart.map((line) => ({
        itemName: line.item.name,
        quantity: line.quantity,
        unitPrice: line.item.price,
        subtotal: line.item.price * line.quantity,
      })),
    }),
    [cart, cartTotal]
  );

  const cartCount = useMemo(
    () => cart.reduce((sum, line) => sum + line.quantity, 0),
    [cart]
  );

  function addToCart(item: MenuItem) {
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
    setCart((prev) => prev.filter((line) => line.item.id !== itemId));
  }

  function clearCart() {
    setCart([]);
    toast.success("Current order cleared.");
  }

  /** Create walk-in order as REPORTED (Reports only — not Kitchen). */
  async function createReportsOrder(waiterId: string) {
    return apiJson<{
      order: {
        orderNumber: string;
        customerName: string;
        orderType?: string;
        total: number;
        createdAt: string;
        status: string;
        servedByName?: string | null;
        items: { itemName: string; quantity: number; unitPrice: number; subtotal: number }[];
        table?: { tableNumber: number } | null;
      };
      restaurant: ReceiptRestaurant;
    }>("/api/dashboard/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        walkingCustomer: true,
        saveToReports: true,
        waiterId,
        items: cart.map((line) => ({
          menuItemId: line.item.id,
          quantity: line.quantity,
        })),
      }),
    });
  }

  async function printCartReceipt(options: BillingOptions, waiterId: string) {
    if (cart.length === 0 || checkoutBusy) return;
    if (!waiterId) {
      toast.error("Select the assigned waiter before printing.");
      return;
    }
    setCheckoutBusy(true);
    let savedOrderNumber: string | null = null;
    try {
      const data = await createReportsOrder(waiterId);
      savedOrderNumber = data.order.orderNumber;
      setCart([]);
      setBillingOpen(false);
      setMobileCartOpen(false);
      await printOrderReceipt(data.order, data.restaurant, options);
      toast.success(`Order ${savedOrderNumber} saved to Reports. Bill, then KOT, sent to printer.`);
    } catch (error) {
      toast.error(
        savedOrderNumber
          ? `Order ${savedOrderNumber} was saved to Reports, but printing failed.`
          : error instanceof Error
            ? error.message
            : "Could not create the walk-in order."
      );
    } finally {
      setCheckoutBusy(false);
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
        busy={checkoutBusy}
        waiters={waiters}
        waitersLoading={waitersLoading}
        onCancel={() => {
          if (!checkoutBusy) setBillingOpen(false);
        }}
        onConfirm={(options, waiterId) => void printCartReceipt(options, waiterId)}
      />
      <div className="rounded-2xl border border-[var(--border)] bg-gradient-to-r from-[var(--bg-soft)] to-[var(--bg-card)] px-5 py-4 shadow-[var(--shadow)]">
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
                    ? "bg-[var(--gold)] text-[var(--navy)] shadow-sm"
                    : "border border-[var(--border)] bg-white/70 text-[var(--text-muted)] hover:border-[var(--gold)]/50 hover:text-[var(--gold-bright)]"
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

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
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
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {cat.items.map((item) => (
                      <article
                        key={`walk-${item.id}`}
                        className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3 transition hover:border-[var(--gold)]/35"
                      >
                        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-soft)]">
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
                          <h4 className="truncate text-sm font-semibold text-[var(--text)]">
                            {item.name}
                          </h4>
                          {item.description ? (
                            <p className="mt-0.5 line-clamp-1 text-xs text-[var(--text-muted)]">
                              {item.description}
                            </p>
                          ) : null}
                          <p className="mt-1 text-sm font-semibold tabular-nums text-[var(--gold-bright)]">
                            {formatMoney(item.price)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => addToCart(item)}
                          aria-label={`Add ${item.name}`}
                          className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-[var(--gold)]/50 bg-[var(--gold)]/10 px-2.5 py-2 text-[11px] font-bold uppercase tracking-wide text-[var(--gold-bright)] transition hover:bg-[var(--gold)]/20"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </button>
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
          className={`hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] xl:sticky xl:top-24 xl:flex xl:h-[calc(100dvh-7rem)] xl:flex-col xl:overflow-hidden ${
            mobileCartOpen
              ? "max-xl:fixed max-xl:inset-x-3 max-xl:bottom-3 max-xl:z-50 max-xl:flex max-xl:max-h-[80dvh] max-xl:flex-col max-xl:shadow-2xl"
              : ""
          }`}
        >
          <div className="flex shrink-0 items-center gap-3 border-b border-[var(--border)] px-4 py-4 sm:px-5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--gold)]/30 bg-[var(--gold)]/10 text-[var(--gold-bright)]">
              <ShoppingBag className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-medium text-[var(--text)]">Current Order</h2>
              <p className="text-xs text-[var(--text-muted)]">
                {cart.length === 0
                  ? "Add items from the menu."
                  : `${cartCount} item${cartCount === 1 ? "" : "s"} · ${cart.length} line${cart.length === 1 ? "" : "s"}`}
              </p>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="shrink-0 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)] transition hover:border-[var(--danger)]/40 hover:text-[var(--danger)]"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              aria-label="Close current order"
              className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-soft)] xl:hidden"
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
                          <p className="truncate text-sm font-medium text-[var(--text)]">
                            {line.item.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => removeFromCart(line.item.id)}
                            className="rounded-lg p-1 text-[var(--text-dim)] transition hover:bg-[var(--danger)]/10 hover:text-[var(--danger)]"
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

          <div className="mt-auto shrink-0 space-y-3 border-t border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-4 sm:px-5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">Subtotal</span>
              <span className="font-display text-xl tabular-nums text-[var(--gold-bright)]">
                {formatMoney(cartTotal)}
              </span>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              GST and any discount are added on this amount when the bill prints.
            </p>
            <button
              type="button"
              disabled={cart.length === 0 || checkoutBusy}
              onClick={() => {
                setMobileCartOpen(false);
                setBillingOpen(true);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--gold)] py-3 text-sm font-bold uppercase tracking-wide text-[var(--navy)] transition hover:brightness-105 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              {checkoutBusy ? "Saving & printing…" : "Print KOT & Bill"}
            </button>
          </div>
        </aside>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--border)] bg-[var(--bg-card)]/95 p-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] backdrop-blur xl:hidden">
        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          className="flex w-full items-center justify-between rounded-xl bg-[var(--gold)] px-4 py-3 text-sm font-semibold text-[var(--navy)]"
        >
          <span className="flex items-center gap-2"><ShoppingBag className="h-4 w-4" /> Current Order · {cartCount} item{cartCount === 1 ? "" : "s"}</span>
          <span>{formatMoney(cartTotal)}</span>
        </button>
      </div>
    </div>
  );
}
