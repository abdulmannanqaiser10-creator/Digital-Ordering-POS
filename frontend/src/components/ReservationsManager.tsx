"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Minus, Plus, Printer, Search, Trash2, X } from "lucide-react";
import {
  printReservationReceipt,
  type ReceiptRestaurant,
  type ReservationReceipt,
} from "@/lib/printReceipt";
import { formatMoney } from "@/lib/utils";
import { toast } from "@/components/ToastProvider";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";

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

const ALL_CATEGORIES = "ALL";

function toLocalDateTimeValue(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ReservationsManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState(ALL_CATEGORIES);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [step, setStep] = useState<"menu" | "details">("menu");
  const [saving, setSaving] = useState(false);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [reservedAt, setReservedAt] = useState(() => toLocalDateTimeValue(new Date()));
  const [advancePayment, setAdvancePayment] = useState("0");

  const load = useCallback(async () => {
    try {
      const data = await apiJson<{ categories?: Category[] }>("/api/dashboard/categories");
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
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const categoryChips = useMemo(
    () =>
      [...categories]
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        .map((c) => ({ id: c.id, name: c.name })),
    [categories]
  );

  const filteredByCategory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories
      .map((cat) => ({
        ...cat,
        items: cat.items.filter((item) => {
          if (!item.available) return false;
          if (activeCategory !== ALL_CATEGORIES && item.categoryId !== activeCategory) return false;
          if (!q) return true;
          return (
            item.name.toLowerCase().includes(q) ||
            (item.description ?? "").toLowerCase().includes(q)
          );
        }),
      }))
      .filter((cat) => cat.items.length > 0)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }, [categories, activeCategory, search]);

  const filteredCount = filteredByCategory.reduce((n, c) => n + c.items.length, 0);

  /** Sum of selected menu items — also the reservation total price. */
  const totalOrderAmount = useMemo(
    () => cart.reduce((sum, line) => sum + line.item.price * line.quantity, 0),
    [cart]
  );
  const reservationTotalPrice = totalOrderAmount;

  const advanceValue = Number(advancePayment);
  const remainingBalance = useMemo(() => {
    if (!Number.isFinite(advanceValue) || advanceValue < 0) return reservationTotalPrice;
    return Math.max(0, Math.round((reservationTotalPrice - advanceValue) * 100) / 100);
  }, [reservationTotalPrice, advanceValue]);

  function addItem(item: MenuItem) {
    setCart((prev) => {
      const existing = prev.find((l) => l.item.id === item.id);
      if (existing) {
        return prev.map((l) =>
          l.item.id === item.id ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [...prev, { item, quantity: 1 }];
    });
  }

  function setQty(itemId: string, quantity: number) {
    setCart((prev) =>
      prev
        .map((l) => (l.item.id === itemId ? { ...l, quantity } : l))
        .filter((l) => l.quantity > 0)
    );
  }

  function goToDetails() {
    if (cart.length === 0) {
      toast.error("Add at least one menu item to the reservation.");
      return;
    }
    setStep("details");
  }

  async function saveAndPrint() {
    if (saving) return;
    const name = customerName.trim();
    const phone = customerPhone.trim();
    if (!name) {
      toast.error("Customer name is required.");
      return;
    }
    if (!phone) {
      toast.error("Customer phone number is required.");
      return;
    }
    if (!reservedAt) {
      toast.error("Reservation date & time is required.");
      return;
    }
    if (!Number.isFinite(advanceValue) || advanceValue < 0) {
      toast.error("Advance payment must be zero or greater.");
      return;
    }
    if (advanceValue > reservationTotalPrice + 0.001) {
      toast.error("Advance payment cannot exceed the reservation total.");
      return;
    }

    setSaving(true);
    try {
      const data = await apiJson<{
        reservation: ReservationReceipt & {
          items: {
            itemName: string;
            quantity: number;
            unitPrice: number;
            subtotal: number;
          }[];
        };
        restaurant: ReceiptRestaurant;
      }>("/api/dashboard/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: name,
          customerPhone: phone,
          reservedAt: new Date(reservedAt).toISOString(),
          advancePayment: advanceValue,
          items: cart.map((line) => ({
            menuItemId: line.item.id,
            quantity: line.quantity,
          })),
        }),
      });

      await printReservationReceipt(
        {
          id: data.reservation.id,
          customerName: data.reservation.customerName,
          customerPhone: data.reservation.customerPhone,
          reservedAt: data.reservation.reservedAt,
          totalAmount: data.reservation.totalAmount,
          advancePayment: data.reservation.advancePayment,
          remainingPayment: data.reservation.remainingPayment,
          items: data.reservation.items.map((i) => ({
            itemName: i.itemName,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            subtotal: i.subtotal,
          })),
        },
        data.restaurant
      );

      toast.success("Reservation saved and receipt sent to printer.");
      setCart([]);
      setCustomerName("");
      setCustomerPhone("");
      setAdvancePayment("0");
      setReservedAt(toLocalDateTimeValue(new Date()));
      setStep("menu");
    } catch (e) {
      toast.error(
        e instanceof ApiError
          ? e.message
          : e instanceof Error
            ? e.message
            : "Could not save reservation."
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading menu…" />;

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
    <div className="space-y-5 pb-8">
      <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--glass-strong)] shadow-[var(--shadow)] backdrop-blur-sm">
        <div className="flex flex-wrap items-center gap-4 border-b border-[var(--border)] px-5 py-4">
          <span className="grid h-11 w-11 place-items-center rounded-xl border border-[var(--gold)]/35 bg-[var(--gold)]/10 text-[var(--gold-bright)]">
            <CalendarClock className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-2xl text-[var(--gold-bright)] sm:text-3xl">
              Reservations
            </h1>
            <p className="mt-0.5 text-sm text-[var(--text-muted)]">
              Build a pre-order, capture advance payment, and print a reservation receipt.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-muted)]">
            <span className={step === "menu" ? "text-[var(--gold-bright)]" : ""}>1 · Menu</span>
            <span className="text-[var(--text-dim)]">/</span>
            <span className={step === "details" ? "text-[var(--gold-bright)]" : ""}>2 · Details</span>
          </div>
        </div>
        {step === "menu" && (
          <div className="flex flex-wrap gap-2 px-5 py-3" role="group" aria-label="Filter menu by category">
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
        )}
      </div>

      {step === "menu" ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text)]">Select menu items</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {filteredCount} available item{filteredCount === 1 ? "" : "s"}
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search menu…"
                  className="input-theme w-full rounded-xl py-2.5 pl-10 pr-3 text-sm"
                />
              </div>
            </div>

            <div className="space-y-6">
              {filteredByCategory.map((cat) => (
                <div key={cat.id}>
                  <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[var(--gold-bright)]">
                    {cat.name}
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {cat.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => addItem(item)}
                        className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3 text-left transition hover:border-[var(--gold)]/50"
                      >
                        <p className="break-words text-sm font-medium leading-snug text-[var(--text)]">
                          {item.name}
                        </p>
                        <p className="mt-1.5 text-sm font-semibold tabular-nums text-[var(--gold-bright)]">
                          {formatMoney(item.price)}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {filteredByCategory.length === 0 && (
                <p className="py-10 text-center text-sm text-[var(--text-muted)]">
                  No menu items match your filters.
                </p>
              )}
            </div>
          </section>

          <aside className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 sm:p-5 xl:sticky xl:top-24 xl:h-fit">
            <h2 className="text-sm font-semibold text-[var(--text)]">Reservation cart</h2>
            <div className="mt-3 space-y-3">
              {cart.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-8 text-center text-sm text-[var(--text-muted)]">
                  No items selected yet.
                </p>
              ) : (
                cart.map((line) => (
                  <div
                    key={line.item.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3"
                  >
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium leading-snug text-[var(--text)]">
                        {line.item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                        {formatMoney(line.item.price)} each
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text)]"
                        onClick={() => setQty(line.item.id, line.quantity - 1)}
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-6 text-center text-sm font-semibold tabular-nums">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text)]"
                        onClick={() => setQty(line.item.id, line.quantity + 1)}
                        aria-label="Increase quantity"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="rounded-lg border border-[var(--danger)]/30 p-1.5 text-[var(--danger)]"
                        onClick={() => setQty(line.item.id, 0)}
                        aria-label="Remove item"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs uppercase tracking-wide text-[var(--text-muted)]">
                  Total Order Amount
                </span>
                <span className="font-display text-lg tabular-nums text-[var(--gold-bright)]">
                  {formatMoney(totalOrderAmount)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={goToDetails}
              disabled={cart.length === 0}
              className="btn-primary mt-4 w-full disabled:opacity-50"
            >
              Continue to customer details
            </button>
          </aside>
        </div>
      ) : (
        <section className="mx-auto max-w-2xl rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-xl text-[var(--gold-bright)]">Customer & payment</h2>
              <p className="mt-0.5 text-sm text-[var(--text-muted)]">
                Confirm guest info, amounts, and print the reservation receipt.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep("menu")}
              className="rounded-lg border border-[var(--border)] p-2 text-[var(--text-muted)] hover:text-[var(--text)]"
              aria-label="Back to menu"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-4">
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium text-[var(--text)]">Customer Name</span>
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="input-theme w-full rounded-xl px-3 py-2.5 text-sm"
                required
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium text-[var(--text)]">
                Customer Phone Number
              </span>
              <input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="input-theme w-full rounded-xl px-3 py-2.5 text-sm"
                inputMode="tel"
                required
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1.5 block font-medium text-[var(--text)]">
                Reservation Date & Time
              </span>
              <input
                type="datetime-local"
                value={reservedAt}
                onChange={(e) => setReservedAt(e.target.value)}
                className="input-theme w-full rounded-xl px-3 py-2.5 text-sm"
                required
              />
            </label>

            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-4">
              <h3 className="text-sm font-semibold text-[var(--text)]">Selected Food Items</h3>
              <ul className="mt-3 space-y-2">
                {cart.map((line) => (
                  <li
                    key={line.item.id}
                    className="flex items-start justify-between gap-3 text-sm text-[var(--text)]"
                  >
                    <span className="min-w-0 break-words leading-snug">
                      {line.item.name} × {line.quantity}
                    </span>
                    <span className="shrink-0 font-medium tabular-nums text-[var(--gold-bright)]">
                      {formatMoney(line.item.price * line.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-[var(--gold)]/30 bg-[var(--gold)]/[0.06] p-4">
              <h3 className="text-sm font-semibold text-[var(--gold-bright)]">Payment summary</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Total Order Amount
                  </p>
                  <p className="mt-1 font-display text-xl tabular-nums text-[var(--text)]">
                    {formatMoney(totalOrderAmount)}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Reservation Total Price
                  </p>
                  <p className="mt-1 font-display text-xl tabular-nums text-[var(--gold-bright)]">
                    {formatMoney(reservationTotalPrice)}
                  </p>
                </div>
                <label className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Advance Payment
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={reservationTotalPrice}
                    step="1"
                    value={advancePayment}
                    onChange={(e) => setAdvancePayment(e.target.value)}
                    className="input-theme mt-1.5 w-full rounded-lg px-2 py-2 text-sm"
                  />
                </label>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Remaining Balance
                  </p>
                  <p className="mt-1 font-display text-xl tabular-nums text-[var(--text)]">
                    {formatMoney(remainingBalance)}
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--text-dim)]">
                    Auto-calculated · Total − Advance
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep("menu")}
                className="btn-secondary"
                disabled={saving}
              >
                Back to menu
              </button>
              <button
                type="button"
                onClick={() => void saveAndPrint()}
                disabled={saving}
                className="btn-primary inline-flex items-center gap-2"
              >
                <Printer className="h-4 w-4" />
                {saving ? "Saving…" : "Save & Print Receipt"}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
