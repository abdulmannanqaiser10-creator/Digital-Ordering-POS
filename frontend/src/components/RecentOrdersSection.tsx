"use client";

import { useCallback, useEffect, useState } from "react";
import { Banknote, CalendarDays, Eye, Printer, Search, X } from "lucide-react";
import { ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { toast } from "@/components/ToastProvider";
import { ApiError, apiJson } from "@/lib/api";
import { formatMoney, statusLabel } from "@/lib/utils";
import {
  printReservationFinalBill,
  type ReceiptRestaurant,
  type ReservationFinalBill,
} from "@/lib/printReceipt";
import { formatPakistanDateTime } from "@/lib/timezone";

type FeedKind = "ALL" | "RESERVATION" | "DINE_IN" | "TAKE_AWAY";

type RecentOrderItem = {
  itemName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
};

type RecentOrder = {
  id: string;
  kind: "ORDER" | "RESERVATION";
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  createdAt: string;
  reservedAt: string | null;
  orderType: string;
  status: string;
  total: number;
  foodTotal: number;
  roomName: string | null;
  roomPrice: number;
  paid: number;
  remaining: number;
  notes: string | null;
  paymentHistory: string | null;
  tableNumber: number | null;
  items: RecentOrderItem[];
};

type PaymentHistoryEntry = {
  amount: number;
  method: string;
  at: string;
  note?: string;
};

const FEED_FILTERS: { key: FeedKind; label: string }[] = [
  { key: "ALL", label: "All" },
  { key: "RESERVATION", label: "Reservation" },
  { key: "DINE_IN", label: "Dine-in" },
  { key: "TAKE_AWAY", label: "Take-away" },
];

const PAYMENT_METHODS = ["CASH", "CARD", "BANK_TRANSFER", "MOBILE_WALLET", "OTHER"];

function parsePaymentHistory(raw: string | null): PaymentHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is PaymentHistoryEntry =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as PaymentHistoryEntry).amount === "number" &&
        typeof (entry as PaymentHistoryEntry).method === "string" &&
        typeof (entry as PaymentHistoryEntry).at === "string"
    );
  } catch {
    return [];
  }
}

function reservationBill(order: RecentOrder): ReservationFinalBill {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone ?? "",
    reservedAt: order.reservedAt ?? order.createdAt,
    roomName: order.roomName,
    roomPrice: order.roomPrice,
    foodTotal: order.foodTotal,
    totalAmount: order.total,
    advancePayment: order.paid,
    remainingPayment: order.remaining,
    status: order.status,
    paymentHistory: order.paymentHistory,
    notes: order.notes,
    items: order.items,
  };
}

export function RecentOrdersSection() {
  const [kind, setKind] = useState<FeedKind>("ALL");
  const [search, setSearch] = useState("");
  const [date, setDate] = useState("");
  const [orders, setOrders] = useState<RecentOrder[]>([]);
  const [restaurant, setRestaurant] = useState<ReceiptRestaurant | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedReservation, setSelectedReservation] = useState<RecentOrder | null>(null);
  const [paymentReservation, setPaymentReservation] = useState<RecentOrder | null>(null);
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [printingId, setPrintingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ kind });
      if (search.trim()) params.set("search", search.trim());
      if (date) params.set("date", date);
      const data = await apiJson<{
        orders: RecentOrder[];
        restaurant: ReceiptRestaurant;
      }>(`/api/dashboard/recent-orders?${params.toString()}`, { cache: "no-store" });
      setOrders(data.orders);
      setRestaurant(data.restaurant);
      setError(null);
    } catch (loadError) {
      setError(
        loadError instanceof ApiError
          ? loadError.message
          : loadError instanceof Error
            ? loadError.message
            : "Could not load recent orders."
      );
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [date, kind, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), search ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, search]);

  async function addPayment() {
    if (!paymentReservation || paymentBusy) return;
    const amount = Number(paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > paymentReservation.remaining + 0.001) {
      toast.error("Enter a valid payment amount up to the remaining balance.");
      return;
    }

    setPaymentBusy(true);
    try {
      await apiJson("/api/dashboard/reservations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "addPayment",
          id: paymentReservation.id,
          amount,
          method: paymentMethod,
        }),
      });
      toast.success("Payment recorded.");
      setPaymentReservation(null);
      setPaymentAmount("");
      await load();
    } catch (paymentError) {
      toast.error(
        paymentError instanceof ApiError
          ? paymentError.message
          : "Could not record this payment."
      );
    } finally {
      setPaymentBusy(false);
    }
  }

  async function printFinalBill(order: RecentOrder) {
    if (printingId) return;
    setPrintingId(order.id);
    try {
      await printReservationFinalBill(
        reservationBill(order),
        restaurant ?? { name: "Cafe Foodizo" }
      );
      toast.success("Final bill sent to the printer.");
    } catch (printError) {
      toast.error(
        printError instanceof Error ? printError.message : "Could not print the final bill."
      );
    } finally {
      setPrintingId(null);
    }
  }

  if (loading && orders.length === 0) return <LoadingBlock label="Loading recent orders…" />;

  return (
    <section className="card overflow-hidden">
      <div className="border-b border-[var(--border)] px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl text-[var(--text)] sm:text-2xl">Recent Orders</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Reservations and café orders, newest first · PKT
            </p>
          </div>
          <label className="relative w-full sm:max-w-xs sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-dim)]" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search customer, phone or order no."
              aria-label="Search recent orders"
              className="input-theme w-full rounded-xl py-2 pl-9 pr-3 text-sm"
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex max-w-full gap-2 overflow-x-auto pb-1">
            {FEED_FILTERS.map((filter) => (
              <button
                key={filter.key}
                type="button"
                aria-pressed={kind === filter.key}
                onClick={() => setKind(filter.key)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  kind === filter.key
                    ? "bg-[var(--gold)] text-[var(--on-gold)]"
                    : "border border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-muted)] hover:border-[var(--gold)]/50 hover:text-[var(--gold-bright)]"
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <CalendarDays className="h-4 w-4 text-[var(--gold-bright)]" />
            <span className="sr-only">Filter by date</span>
            <input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              className="input-theme rounded-lg px-2 py-1.5 text-xs"
            />
            {date ? (
              <button
                type="button"
                onClick={() => setDate("")}
                aria-label="Clear date filter"
                className="rounded-full p-1 text-[var(--text-muted)] hover:bg-[var(--bg-soft)] hover:text-[var(--gold-bright)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </label>
        </div>
      </div>

      {error ? (
        <div className="px-4 py-5 sm:px-5">
          <ErrorBlock
            message={error}
            onRetry={() => {
              setRetrying(true);
              void load();
            }}
            retrying={retrying}
          />
        </div>
      ) : loading ? (
        <LoadingBlock label="Updating recent orders…" />
      ) : orders.length === 0 ? (
        <p className="px-4 py-9 text-center text-sm text-[var(--text-muted)] sm:px-5">
          No orders match these filters.
        </p>
      ) : (
        <div className="divide-y divide-[var(--border)]/70">
          {orders.map((order) => {
            const isReservation = order.kind === "RESERVATION";
            const paymentLabel =
              order.remaining > 0.001
                ? order.paid > 0
                  ? "Partially Paid"
                  : "Unpaid"
                : "Paid";
            const itemSummary = order.items
              .slice(0, 3)
              .map((item) => `${item.itemName} ×${item.quantity}`)
              .join(", ");

            return (
              <article
                key={`${order.kind}:${order.id}`}
                className="grid min-w-0 gap-4 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[var(--gold)]/35 bg-[var(--gold-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--gold-bright)]">
                      {isReservation ? "Reservation" : order.orderType === "TAKE_AWAY" ? "Take-away" : "Dine-in"}
                    </span>
                    {isReservation && order.roomName ? (
                      <span className="text-xs text-[var(--text-muted)]">{order.roomName}</span>
                    ) : null}
                    {isReservation ? (
                      <span className="rounded-full border border-[var(--gold)]/30 bg-[var(--gold-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--gold-bright)]">
                        {order.status === "CANCELLED" ? "Cancelled" : paymentLabel}
                      </span>
                    ) : null}
                    <span className="text-xs text-[var(--text-dim)]">
                      {formatPakistanDateTime(order.reservedAt ?? order.createdAt)}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <h3 className="font-semibold text-[var(--text)]">{order.customerName || "—"}</h3>
                    <span className="text-xs font-medium text-[var(--gold-dim)]">#{order.orderNumber}</span>
                    {order.customerPhone ? (
                      <span className="text-xs text-[var(--text-muted)]">{order.customerPhone}</span>
                    ) : null}
                    {!isReservation && order.tableNumber ? (
                      <span className="text-xs text-[var(--text-muted)]">
                        Table {order.tableNumber}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 truncate text-sm text-[var(--text-muted)]" title={itemSummary}>
                    {itemSummary || "No items"}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <span className="font-semibold text-[var(--text)]">
                      Total {formatMoney(order.total)}
                    </span>
                    {isReservation ? (
                      <>
                        <span className="text-[var(--text-muted)]">
                          Room {formatMoney(order.roomPrice)} · Food {formatMoney(order.foodTotal)}
                        </span>
                        <span className="font-semibold text-[var(--gold-bright)]">
                          Paid {formatMoney(order.paid)} · Remaining {formatMoney(order.remaining)}
                        </span>
                      </>
                    ) : (
                      <span className="text-[var(--text-muted)]">{statusLabel(order.status)}</span>
                    )}
                  </div>
                </div>

                {isReservation ? (
                  <div className="flex flex-wrap gap-2 lg:justify-end">
                    <button
                      type="button"
                      onClick={() => setSelectedReservation(order)}
                      className="btn-secondary inline-flex items-center gap-1.5 text-xs"
                    >
                      <Eye className="h-3.5 w-3.5" /> View details
                    </button>
                    {order.remaining > 0.001 && order.status !== "CANCELLED" ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPaymentReservation(order);
                          setPaymentAmount(String(order.remaining));
                          setPaymentMethod("CASH");
                        }}
                        className="btn-secondary inline-flex items-center gap-1.5 text-xs"
                      >
                        <Banknote className="h-3.5 w-3.5" /> Add payment
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={printingId === order.id}
                      onClick={() => void printFinalBill(order)}
                      className="btn-primary inline-flex items-center gap-1.5 text-xs disabled:opacity-50"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      {printingId === order.id ? "Printing…" : "Print Final Bill"}
                    </button>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      {selectedReservation ? (
        <ReservationDetailsDialog
          order={selectedReservation}
          onClose={() => setSelectedReservation(null)}
        />
      ) : null}

      {paymentReservation ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay)] p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !paymentBusy) setPaymentReservation(null);
          }}
        >
          <section
            className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow-md)]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="recent-payment-title"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="recent-payment-title" className="font-display text-xl text-[var(--text)]">
                  Add reservation payment
                </h2>
                <p className="mt-1 text-sm text-[var(--text-muted)]">
                  #{paymentReservation.orderNumber} · Remaining {formatMoney(paymentReservation.remaining)}
                </p>
              </div>
              <button
                type="button"
                disabled={paymentBusy}
                onClick={() => setPaymentReservation(null)}
                aria-label="Close payment dialog"
                className="rounded-full p-2 text-[var(--text-muted)] hover:bg-[var(--bg-soft)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="mt-4 block text-sm">
              <span className="mb-1.5 block text-[var(--text-muted)]">Amount</span>
              <input
                type="number"
                min="0.01"
                max={paymentReservation.remaining}
                step="0.01"
                value={paymentAmount}
                onChange={(event) => setPaymentAmount(event.target.value)}
                className="input-theme w-full rounded-xl px-3 py-2.5"
              />
            </label>
            <label className="mt-3 block text-sm">
              <span className="mb-1.5 block text-[var(--text-muted)]">Payment method</span>
              <select
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value)}
                className="input-theme w-full rounded-xl px-3 py-2.5"
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method} value={method}>
                    {method.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={paymentBusy}
              onClick={() => void addPayment()}
              className="btn-primary mt-5 w-full disabled:opacity-50"
            >
              {paymentBusy ? "Recording payment…" : "Record payment"}
            </button>
          </section>
        </div>
      ) : null}
    </section>
  );
}

function ReservationDetailsDialog({
  order,
  onClose,
}: {
  order: RecentOrder;
  onClose: () => void;
}) {
  const payments = parsePaymentHistory(order.paymentHistory);
  const rows: [string, string][] = [
    ["Reservation", `#${order.orderNumber}`],
    ["Customer", order.customerName],
    ["Phone", order.customerPhone || "—"],
    ["Reservation date", formatPakistanDateTime(order.reservedAt ?? order.createdAt)],
    ["Room", order.roomName || "—"],
    ["Room price", formatMoney(order.roomPrice)],
    ["Food total", formatMoney(order.foodTotal)],
    ["Grand total", formatMoney(order.total)],
    ["Paid", formatMoney(order.paid)],
    ["Remaining", formatMoney(order.remaining)],
    [
      "Status",
      order.status === "CANCELLED"
        ? "Cancelled"
        : order.remaining > 0.001
          ? order.paid > 0
            ? "Partially Paid"
            : "Unpaid"
          : "Paid",
    ],
    ["Notes", order.notes || "—"],
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay)] p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow-md)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reservation-details-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="reservation-details-title" className="font-display text-xl text-[var(--text)]">
              Reservation details
            </h2>
            <p className="mt-1 text-sm text-[var(--text-muted)]">#{order.orderNumber}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close reservation details"
            className="rounded-full p-2 text-[var(--text-muted)] hover:bg-[var(--bg-soft)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <dl className="mt-4 grid gap-2 sm:grid-cols-2">
          {rows.map(([label, value]) => (
            <div key={label} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
              <dt className="text-xs text-[var(--text-muted)]">{label}</dt>
              <dd className="mt-1 break-words text-sm font-medium text-[var(--text)]">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-[var(--text)]">Food items</h3>
          <div className="mt-2 divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
            {order.items.map((item, index) => (
              <div
                key={`${item.itemName}-${index}`}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <span className="min-w-0 flex-1 text-[var(--text)]">
                  {item.itemName} × {item.quantity}
                </span>
                <span className="text-[var(--text-muted)]">
                  {formatMoney(item.unitPrice)} · {formatMoney(item.subtotal)}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-4">
          <h3 className="text-sm font-semibold text-[var(--text)]">Payment history</h3>
          {payments.length ? (
            <ul className="mt-2 space-y-2">
              {payments.map((payment, index) => (
                <li
                  key={`${payment.at}-${index}`}
                  className="flex flex-wrap justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm"
                >
                  <span className="text-[var(--text-muted)]">
                    {payment.method} · {formatPakistanDateTime(payment.at)}
                    {payment.note ? ` · ${payment.note}` : ""}
                  </span>
                  <span className="font-semibold text-[var(--text)]">{formatMoney(payment.amount)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-[var(--text-muted)]">No payments recorded.</p>
          )}
        </div>
      </section>
    </div>
  );
}
