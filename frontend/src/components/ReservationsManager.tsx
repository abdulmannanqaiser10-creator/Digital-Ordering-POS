"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Banknote,
  CalendarClock,
  CheckCircle2,
  DoorOpen,
  Eye,
  Minus,
  Pencil,
  Plus,
  Printer,
  Save,
  Search,
  Settings2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  printReservationFinalBill,
  printReservationKot,
  type ReceiptRestaurant,
  type ReservationFinalBill,
} from "@/lib/printReceipt";
import { formatMoney } from "@/lib/utils";
import { toast } from "@/components/ToastProvider";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";
import {
  formatPakistanDateTime,
  isReservationExpired,
  pakistanDateKey,
  pakistanDateTimeToIso,
} from "@/lib/timezone";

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

type PrivateRoom = {
  id: string;
  name: string;
  price: number;
  sortOrder: number;
  active: boolean;
};

type ReservationItem = {
  id: string;
  itemName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
};

type ReservationRow = {
  id: string;
  orderNumber: string | null;
  customerName: string;
  customerPhone: string;
  reservedAt: string;
  totalAmount: number;
  foodTotal: number;
  roomId: string | null;
  roomName: string | null;
  roomPrice: number;
  guestCount: number | null;
  notes: string | null;
  paymentHistory: string | null;
  advancePayment: number;
  remainingPayment: number;
  status: string;
  movedToOrdersAt: string | null;
  items: ReservationItem[];
};

type Stats = {
  todayCount: number;
  upcomingCount: number;
  totalAdvance: number;
  pendingBalance: number;
};

type CartLine = {
  item: MenuItem;
  quantity: number;
};

const ALL_CATEGORIES = "ALL";

function toDateOnlyValue(d: Date) {
  return pakistanDateKey(d);
}

function combineDateAndTime(dateStr: string, timeStr: string): string {
  return pakistanDateTimeToIso(dateStr, timeStr || "12:00");
}

function formatReservedAt(iso: string) {
  return formatPakistanDateTime(iso);
}

function statusChipClass(status: string) {
  if (status === "COMPLETED") return "border-emerald-500/40 bg-emerald-500/10 text-emerald-400";
  if (status === "CANCELLED") return "border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-dim)]";
  if (status === "PARTIAL") return "border-amber-500/40 bg-amber-500/10 text-amber-400";
  return "border-[var(--gold)]/40 bg-[var(--gold)]/10 text-[var(--gold-bright)]";
}

export function ReservationsManager() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [reservations, setReservations] = useState<ReservationRow[]>([]);
  const [rooms, setRooms] = useState<PrivateRoom[]>([]);
  const [stats, setStats] = useState<Stats>({
    todayCount: 0,
    upcomingCount: 0,
    totalAdvance: 0,
    pendingBalance: 0,
  });
  const [bookedRoomIds, setBookedRoomIds] = useState<string[]>([]);
  const [restaurant, setRestaurant] = useState<ReceiptRestaurant | null>(null);

  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [panel, setPanel] = useState<"list" | "new" | "rooms">("list");
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState(ALL_CATEGORIES);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [wizardStep, setWizardStep] = useState<"menu" | "room" | "details">("menu");
  const [saving, setSaving] = useState(false);

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [reserveDate, setReserveDate] = useState(() => toDateOnlyValue(new Date()));
  const [reserveTime, setReserveTime] = useState("18:00");

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [guestCount, setGuestCount] = useState("");
  const [notes, setNotes] = useState("");
  const [advancePayment, setAdvancePayment] = useState("0");

  const [viewId, setViewId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [payId, setPayId] = useState<string | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editGuests, setEditGuests] = useState("");

  const [roomDrafts, setRoomDrafts] = useState<PrivateRoom[]>([]);
  const [savingRooms, setSavingRooms] = useState(false);

  const loadReservations = useCallback(async (dateForBooking?: string) => {
    const q = dateForBooking ? `?date=${encodeURIComponent(dateForBooking)}` : "";
    const data = await apiJson<{
      reservations: ReservationRow[];
      rooms: PrivateRoom[];
      stats: Stats;
      bookedRoomIds: string[];
      restaurant?: ReceiptRestaurant;
    }>(`/api/dashboard/reservations${q}`);
    setReservations(data.reservations ?? []);
    setRooms(data.rooms ?? []);
    setStats(
      data.stats ?? { todayCount: 0, upcomingCount: 0, totalAdvance: 0, pendingBalance: 0 }
    );
    setBookedRoomIds(data.bookedRoomIds ?? []);
    if (data.restaurant) setRestaurant(data.restaurant);
    setRoomDrafts(data.rooms ?? []);
    return data;
  }, []);

  const load = useCallback(async () => {
    try {
      const [catData] = await Promise.all([
        apiJson<{ categories?: Category[] }>("/api/dashboard/categories"),
        loadReservations(reserveDate),
      ]);
      setCategories(catData.categories ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load reservations.");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, [loadReservations, reserveDate]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (wizardStep !== "room" && wizardStep !== "details") return;
    const t = setTimeout(() => {
      void loadReservations(reserveDate).catch(() => {});
    }, 0);
    return () => clearTimeout(t);
  }, [reserveDate, wizardStep, loadReservations]);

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

  const foodTotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.item.price * line.quantity, 0),
    [cart]
  );

  const selectedRoom = rooms.find((r) => r.id === selectedRoomId) ?? null;
  const roomPrice = selectedRoom?.price ?? 0;
  const grandTotal = Math.round((foodTotal + roomPrice) * 100) / 100;
  const advanceValue = Number(advancePayment);
  const remainingBalance = useMemo(() => {
    if (!Number.isFinite(advanceValue) || advanceValue < 0) return grandTotal;
    return Math.max(0, Math.round((grandTotal - advanceValue) * 100) / 100);
  }, [grandTotal, advanceValue]);

  const filteredReservations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reservations.filter(
      (r) =>
        !r.movedToOrdersAt &&
        !isReservationExpired(r.reservedAt, new Date(nowMs)) &&
        (!q ||
          r.customerName.toLowerCase().includes(q) ||
          r.customerPhone.includes(q) ||
          (r.orderNumber ?? "").toLowerCase().includes(q) ||
          (r.roomName ?? "").toLowerCase().includes(q))
    );
  }, [reservations, search, nowMs]);

  const viewReservation = viewId ? reservations.find((r) => r.id === viewId) : null;
  const payReservation = payId ? reservations.find((r) => r.id === payId) : null;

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

  function resetWizard() {
    setCart([]);
    setWizardStep("menu");
    setSelectedRoomId(null);
    setCustomerName("");
    setCustomerPhone("");
    setGuestCount("");
    setNotes("");
    setAdvancePayment("0");
    setReserveDate(toDateOnlyValue(new Date()));
    setReserveTime("18:00");
  }

  function goToRoom() {
    if (cart.length === 0) {
      toast.error("Add at least one menu item.");
      return;
    }
    setWizardStep("room");
  }

  function goToDetails() {
    if (!selectedRoomId) {
      toast.error("Select a private room.");
      return;
    }
    if (bookedRoomIds.includes(selectedRoomId)) {
      toast.error("That room is already booked on the selected date.");
      return;
    }
    setWizardStep("details");
  }

  function reservationToBill(r: ReservationRow): ReservationFinalBill {
    return {
      id: r.id,
      orderNumber: r.orderNumber,
      customerName: r.customerName,
      customerPhone: r.customerPhone,
      reservedAt: r.reservedAt,
      roomName: r.roomName,
      roomPrice: r.roomPrice,
      foodTotal: r.foodTotal || r.items.reduce((s, i) => s + i.subtotal, 0),
      totalAmount: r.totalAmount,
      advancePayment: r.advancePayment,
      remainingPayment: r.remainingPayment,
      status: r.status,
      paymentHistory: r.paymentHistory,
      items: r.items.map((i) => ({
        itemName: i.itemName,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        subtotal: i.subtotal,
      })),
    };
  }

  async function saveAndPrintKot() {
    if (saving) return;
    const name = customerName.trim();
    const phone = customerPhone.trim();
    if (!name) {
      toast.error("Customer name is required.");
      return;
    }
    if (!phone) {
      toast.error("Customer phone is required.");
      return;
    }
    if (!selectedRoomId) {
      toast.error("Select a room.");
      return;
    }
    if (!Number.isFinite(advanceValue) || advanceValue < 0) {
      toast.error("Advance payment must be zero or greater.");
      return;
    }
    if (advanceValue > grandTotal + 0.001) {
      toast.error("Advance cannot exceed grand total.");
      return;
    }

    setSaving(true);
    try {
      const data = await apiJson<{
        reservation: ReservationRow;
        restaurant: ReceiptRestaurant;
      }>("/api/dashboard/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: name,
          customerPhone: phone,
          reservedAt: combineDateAndTime(reserveDate, reserveTime),
          roomId: selectedRoomId,
          guestCount: guestCount ? Number(guestCount) : undefined,
          notes: notes.trim() || undefined,
          advancePayment: advanceValue,
          items: cart.map((line) => ({
            menuItemId: line.item.id,
            quantity: line.quantity,
          })),
        }),
      });

      setRestaurant(data.restaurant);

      await printReservationKot(
        {
          id: data.reservation.id,
          orderNumber: data.reservation.orderNumber,
          customerName: data.reservation.customerName,
          reservedAt: data.reservation.reservedAt,
          roomName: data.reservation.roomName,
          notes: data.reservation.notes,
          items: data.reservation.items.map((i) => ({
            itemName: i.itemName,
            quantity: i.quantity,
          })),
        },
        data.restaurant
      );

      toast.success("Reservation saved — KOT sent to printer.");
      resetWizard();
      setPanel("list");
      await loadReservations(reserveDate);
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

  async function submitEdit() {
    if (!editId) return;
    try {
      await apiJson("/api/dashboard/reservations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateDetails",
          id: editId,
          customerName: editName.trim(),
          customerPhone: editPhone.trim(),
          notes: editNotes,
          guestCount: editGuests ? Number(editGuests) : null,
        }),
      });
      toast.success("Reservation updated.");
      setEditId(null);
      await loadReservations(reserveDate);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Update failed.");
    }
  }

  async function submitPayment() {
    if (!payReservation || !payId) return;
    const amount = Number(payAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error("Enter a valid payment amount.");
      return;
    }
    try {
      await apiJson("/api/dashboard/reservations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "addPayment",
          id: payId,
          amount,
          method: "CASH",
        }),
      });
      toast.success("Payment recorded.");
      setPayId(null);
      setPayAmount("");
      await loadReservations(reserveDate);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Payment failed.");
    }
  }

  async function completeAndPrint(r: ReservationRow) {
    try {
      const data = await apiJson<{
        reservation: ReservationRow;
        restaurant: ReceiptRestaurant;
        readyToPrint?: boolean;
      }>("/api/dashboard/reservations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "complete", id: r.id }),
      });

      const rest = data.restaurant ?? restaurant ?? { name: "Cafe Foodizo" };
      await printReservationFinalBill(reservationToBill(data.reservation), rest);
      toast.success("Reservation completed — final bill printed.");
      await loadReservations(reserveDate);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not complete reservation.");
    }
  }

  async function saveRooms() {
    if (savingRooms) return;
    setSavingRooms(true);
    try {
      const data = await apiJson<{ rooms: PrivateRoom[] }>("/api/dashboard/reservations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "updateRooms",
          rooms: roomDrafts.map((r, i) => ({
            id: r.id,
            name: r.name,
            price: r.price,
            sortOrder: r.sortOrder ?? i + 1,
            active: r.active,
          })),
        }),
      });
      setRooms(data.rooms);
      setRoomDrafts(data.rooms);
      toast.success("Room settings saved.");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save rooms.");
    } finally {
      setSavingRooms(false);
    }
  }

  if (loading) return <LoadingBlock label="Loading reservations…" />;

  if (error && categories.length === 0 && reservations.length === 0) {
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
            <h1 className="font-display text-2xl text-[var(--text)] sm:text-3xl">Reservations</h1>
            <p className="mt-0.5 text-sm text-[var(--text-muted)]">
              Private rooms, pre-orders, advances, and kitchen tickets.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["list", "Bookings"],
                ["new", "New reservation"],
                ["rooms", "Rooms"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setPanel(key);
                  if (key === "new") setWizardStep("menu");
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  panel === key
                    ? "bg-[var(--gold)] text-[var(--on-gold)]"
                    : "border border-[var(--border-strong)] bg-[var(--bg-card)] text-[var(--text-muted)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: "Today's reservations", value: String(stats.todayCount), icon: CalendarClock },
            { label: "Upcoming", value: String(stats.upcomingCount), icon: Users },
            { label: "Total advance", value: formatMoney(stats.totalAdvance), icon: Banknote },
            { label: "Pending balance", value: formatMoney(stats.pendingBalance), icon: DoorOpen },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-4"
            >
              <div className="flex items-center gap-2 text-[var(--text-muted)]">
                <card.icon className="h-4 w-4 text-[var(--gold-bright)]" />
                <span className="text-xs font-semibold uppercase tracking-wide">{card.label}</span>
              </div>
              <p className="mt-2 font-display text-2xl tabular-nums text-[var(--gold-bright)]">
                {card.value}
              </p>
            </div>
          ))}
        </div>
      </div>

      {panel === "rooms" && (
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
          <div className="mb-4 flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-[var(--gold-bright)]" />
            <h2 className="font-display text-lg text-[var(--text)]">Private room pricing</h2>
          </div>
          <div className="space-y-3">
            {roomDrafts.map((room, idx) => (
              <div
                key={room.id}
                className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-4 sm:grid-cols-[1fr_140px_100px_auto]"
              >
                <input
                  value={room.name}
                  onChange={(e) =>
                    setRoomDrafts((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                    )
                  }
                  className="input-theme rounded-xl px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  min={0}
                  value={room.price}
                  onChange={(e) =>
                    setRoomDrafts((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, price: Number(e.target.value) } : r
                      )
                    )
                  }
                  className="input-theme rounded-xl px-3 py-2 text-sm"
                />
                <label className="flex items-center gap-2 text-sm text-[var(--text-muted)]">
                  <input
                    type="checkbox"
                    checked={room.active}
                    onChange={(e) =>
                      setRoomDrafts((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, active: e.target.checked } : r))
                      )
                    }
                  />
                  Active
                </label>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void saveRooms()}
            disabled={savingRooms}
            className="btn-primary mt-4 inline-flex items-center gap-2"
          >
            <Save className="h-4 w-4" />
            {savingRooms ? "Saving…" : "Save room settings"}
          </button>
        </section>
      )}

      {panel === "list" && (
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[var(--text)]">All reservations</h2>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-dim)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search guest, phone, room…"
                className="input-theme w-full rounded-xl py-2 pl-10 pr-3 text-sm"
              />
            </div>
          </div>

          {filteredReservations.length === 0 ? (
            <EmptyBlock
              title="No reservations yet"
              hint="Start a new reservation to book a private room and pre-order food."
            />
          ) : (
            <div className="space-y-3">
              {filteredReservations.map((r) => (
                <article
                  key={r.id}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--text)]">
                        {r.customerName}
                        {r.orderNumber ? (
                          <span className="ml-2 text-xs font-normal text-[var(--text-muted)]">
                            #{r.orderNumber}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 text-sm text-[var(--text-muted)]">
                        {formatReservedAt(r.reservedAt)}
                        {r.roomName ? ` · ${r.roomName}` : ""}
                        {r.guestCount ? ` · ${r.guestCount} guests` : ""}
                      </p>
                      <p className="mt-1 text-sm tabular-nums text-[var(--gold-bright)]">
                        {formatMoney(r.totalAmount)} total · Paid {formatMoney(r.advancePayment)} ·
                        Due {formatMoney(r.remainingPayment)}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusChipClass(r.status)}`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="btn-secondary inline-flex items-center gap-1.5 text-xs"
                      onClick={() => setViewId(r.id)}
                    >
                      <Eye className="h-3.5 w-3.5" /> View
                    </button>
                    <button
                      type="button"
                      className="btn-secondary inline-flex items-center gap-1.5 text-xs"
                      onClick={() => {
                        setEditId(r.id);
                        setEditName(r.customerName);
                        setEditPhone(r.customerPhone);
                        setEditNotes(r.notes ?? "");
                        setEditGuests(r.guestCount ? String(r.guestCount) : "");
                      }}
                      disabled={r.status === "COMPLETED" || r.status === "CANCELLED"}
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      type="button"
                      className="btn-secondary inline-flex items-center gap-1.5 text-xs"
                      onClick={() => {
                        setPayId(r.id);
                        setPayAmount(String(r.remainingPayment));
                      }}
                      disabled={
                        r.status === "COMPLETED" ||
                        r.status === "CANCELLED" ||
                        r.remainingPayment <= 0
                      }
                    >
                      <Banknote className="h-3.5 w-3.5" /> Add payment
                    </button>
                    <button
                      type="button"
                      className="btn-primary inline-flex items-center gap-1.5 text-xs"
                      onClick={() => void completeAndPrint(r)}
                      disabled={r.status === "COMPLETED" || r.status === "CANCELLED"}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Complete &amp; print bill
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {panel === "new" && (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
            <span className={wizardStep === "menu" ? "text-[var(--gold-bright)]" : ""}>
              1 · Menu
            </span>
            <span>/</span>
            <span className={wizardStep === "room" ? "text-[var(--gold-bright)]" : ""}>
              2 · Room
            </span>
            <span>/</span>
            <span className={wizardStep === "details" ? "text-[var(--gold-bright)]" : ""}>
              3 · Details
            </span>
          </div>

          {wizardStep === "menu" && (
            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
              <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap gap-2">
                  {[{ id: ALL_CATEGORIES, name: "All" }, ...categoryChips].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setActiveCategory(cat.id)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        activeCategory === cat.id
                          ? "bg-[var(--gold)] text-[var(--on-gold)]"
                          : "border border-[var(--border)] bg-[var(--bg-card)]"
                      }`}
                    >
                      {cat.name}
                    </button>
                  ))}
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
                            className="rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3 text-left hover:border-[var(--gold)]/50"
                          >
                            <p className="text-sm font-medium text-[var(--text)]">{item.name}</p>
                            <p className="mt-1 text-sm font-semibold text-[var(--gold-bright)]">
                              {formatMoney(item.price)}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
              <aside className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
                <h2 className="text-sm font-semibold">Cart</h2>
                <div className="mt-3 space-y-2">
                  {cart.map((line) => (
                    <div
                      key={line.item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-card)] p-2"
                    >
                      <span className="min-w-0 text-sm">{line.item.name}</span>
                      <div className="flex items-center gap-1">
                        <button type="button" onClick={() => setQty(line.item.id, line.quantity - 1)}>
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center text-sm">{line.quantity}</span>
                        <button type="button" onClick={() => setQty(line.item.id, line.quantity + 1)}>
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => setQty(line.item.id, 0)}>
                          <Trash2 className="h-3.5 w-3.5 text-[var(--danger)]" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-sm">
                  Food total:{" "}
                  <strong className="text-[var(--gold-bright)]">{formatMoney(foodTotal)}</strong>
                </p>
                <button type="button" className="btn-primary mt-4 w-full" onClick={goToRoom}>
                  Continue to room selection
                </button>
              </aside>
            </div>
          )}

          {wizardStep === "room" && (
            <section className="mx-auto max-w-3xl rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <div className="mb-4 grid gap-3 sm:grid-cols-2">
                <label className="text-sm">
                  <span className="mb-1 block font-medium">Reservation date</span>
                  <input
                    type="date"
                    value={reserveDate}
                    onChange={(e) => setReserveDate(e.target.value)}
                    className="input-theme w-full rounded-xl px-3 py-2"
                  />
                </label>
                <label className="text-sm">
                  <span className="mb-1 block font-medium">Time</span>
                  <input
                    type="time"
                    value={reserveTime}
                    onChange={(e) => setReserveTime(e.target.value)}
                    className="input-theme w-full rounded-xl px-3 py-2"
                  />
                </label>
              </div>
              <RoomsGrid
                rooms={rooms.filter((r) => r.active)}
                bookedRoomIds={bookedRoomIds}
                selectedRoomId={selectedRoomId}
                onSelect={setSelectedRoomId}
              />
              <div className="mt-5 flex gap-2">
                <button type="button" className="btn-secondary" onClick={() => setWizardStep("menu")}>
                  Back
                </button>
                <button type="button" className="btn-primary" onClick={goToDetails}>
                  Continue to customer details
                </button>
              </div>
            </section>
          )}

          {wizardStep === "details" && (
            <section className="mx-auto max-w-2xl rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5">
              <p className="mb-4 text-sm text-[var(--text-muted)]">
                {selectedRoom?.name} on {reserveDate} at {reserveTime}
              </p>
              <div className="space-y-3">
                <input
                  placeholder="Customer name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm"
                />
                <input
                  placeholder="Phone (10+ digits)"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm"
                  inputMode="tel"
                />
                <input
                  placeholder="Guest count (optional)"
                  value={guestCount}
                  onChange={(e) => setGuestCount(e.target.value)}
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm"
                  type="number"
                  min={1}
                />
                <textarea
                  placeholder="Notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm"
                  rows={2}
                />
                <input
                  placeholder="Amount paid now"
                  value={advancePayment}
                  onChange={(e) => setAdvancePayment(e.target.value)}
                  className="input-theme w-full rounded-xl px-3 py-2 text-sm"
                  type="number"
                  min={0}
                />
              </div>
              <div className="mt-4 rounded-xl border border-[var(--gold)]/30 bg-[var(--gold)]/[0.06] p-4 text-sm">
                <SummaryRow label="Room price" value={formatMoney(roomPrice)} />
                <SummaryRow label="Food total" value={formatMoney(foodTotal)} />
                <SummaryRow label="Grand total" value={formatMoney(grandTotal)} strong />
                <SummaryRow label="Paid" value={formatMoney(advanceValue)} />
                <SummaryRow label="Remaining (PKR)" value={formatMoney(remainingBalance)} />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" onClick={() => setWizardStep("room")}>
                  Back
                </button>
                <button
                  type="button"
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={saving}
                  onClick={() => void saveAndPrintKot()}
                >
                  <Printer className="h-4 w-4" />
                  {saving ? "Saving…" : "Save & print KOT"}
                </button>
              </div>
            </section>
          )}
        </>
      )}

      {viewReservation && (
        <Modal onClose={() => setViewId(null)} title="Reservation details">
          <dl className="space-y-2 text-sm">
            <Row k="Guest" v={viewReservation.customerName} />
            <Row k="Phone" v={viewReservation.customerPhone} />
            <Row k="When" v={formatReservedAt(viewReservation.reservedAt)} />
            <Row k="Room" v={viewReservation.roomName ?? "—"} />
            <Row k="Status" v={viewReservation.status} />
            <Row k="Total" v={formatMoney(viewReservation.totalAmount)} />
            <Row k="Paid" v={formatMoney(viewReservation.advancePayment)} />
            <Row k="Due" v={formatMoney(viewReservation.remainingPayment)} />
          </dl>
          <ul className="mt-4 space-y-1 text-sm">
            {viewReservation.items.map((i) => (
              <li key={i.id}>
                {i.itemName} × {i.quantity}
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {editId && (
        <Modal onClose={() => setEditId(null)} title="Edit reservation">
          <EditFields
            editName={editName}
            setEditName={setEditName}
            editPhone={editPhone}
            setEditPhone={setEditPhone}
            editGuests={editGuests}
            setEditGuests={setEditGuests}
            editNotes={editNotes}
            setEditNotes={setEditNotes}
            onSave={() => void submitEdit()}
          />
        </Modal>
      )}

      {payReservation && payId && (
        <Modal onClose={() => setPayId(null)} title="Add payment">
          <p className="text-sm text-[var(--text-muted)]">
            Remaining: {formatMoney(payReservation.remainingPayment)}
          </p>
          <input
            type="number"
            min={0}
            max={payReservation.remainingPayment}
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
            className="input-theme mt-3 w-full rounded-xl px-3 py-2"
          />
          <button type="button" className="btn-primary mt-4 w-full" onClick={() => void submitPayment()}>
            Record payment
          </button>
        </Modal>
      )}
    </div>
  );
}

function RoomsGrid({
  rooms,
  bookedRoomIds,
  selectedRoomId,
  onSelect,
}: {
  rooms: PrivateRoom[];
  bookedRoomIds: string[];
  selectedRoomId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {rooms.map((room) => {
        const booked = bookedRoomIds.includes(room.id);
        const selected = selectedRoomId === room.id;
        return (
          <button
            key={room.id}
            type="button"
            disabled={booked}
            onClick={() => onSelect(room.id)}
            className={`rounded-xl border p-4 text-left transition ${
              booked
                ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg-card)] opacity-50"
                : selected
                  ? "border-[var(--gold)] bg-[var(--gold)]/[0.08] shadow-[0_0_0_1px_var(--gold)]"
                  : "border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--gold)]/40"
            }`}
          >
            <p className="font-semibold text-[var(--text)]">{room.name}</p>
            <p className="mt-1 text-[var(--gold-bright)]">{formatMoney(room.price)}</p>
            {booked ? (
              <p className="mt-2 text-xs font-semibold text-[var(--danger)]">Booked this day</p>
            ) : selected ? (
              <p className="mt-2 text-xs text-[var(--gold-bright)]">Selected</p>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function SummaryRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex justify-between gap-3 py-0.5">
      <span className="text-[var(--text-muted)]">{label}</span>
      <span className={strong ? "font-semibold text-[var(--gold-bright)]" : "tabular-nums"}>
        {value}
      </span>
    </div>
  );
}

function EditFields(props: {
  editName: string;
  setEditName: (v: string) => void;
  editPhone: string;
  setEditPhone: (v: string) => void;
  editGuests: string;
  setEditGuests: (v: string) => void;
  editNotes: string;
  setEditNotes: (v: string) => void;
  onSave: () => void;
}) {
  return (
    <div className="space-y-3">
      <input
        value={props.editName}
        onChange={(e) => props.setEditName(e.target.value)}
        className="input-theme w-full rounded-xl px-3 py-2 text-sm"
        placeholder="Name"
      />
      <input
        value={props.editPhone}
        onChange={(e) => props.setEditPhone(e.target.value)}
        className="input-theme w-full rounded-xl px-3 py-2 text-sm"
        placeholder="Phone"
      />
      <input
        value={props.editGuests}
        onChange={(e) => props.setEditGuests(e.target.value)}
        className="input-theme w-full rounded-xl px-3 py-2 text-sm"
        placeholder="Guests"
        type="number"
      />
      <textarea
        value={props.editNotes}
        onChange={(e) => props.setEditNotes(e.target.value)}
        className="input-theme w-full rounded-xl px-3 py-2 text-sm"
        rows={2}
        placeholder="Notes"
      />
      <button type="button" className="btn-primary w-full" onClick={props.onSave}>
        Save changes
      </button>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-[var(--text-muted)]">{k}</dt>
      <dd className="text-[var(--text)]">{v}</dd>
    </div>
  );
}

function Modal({
  children,
  title,
  onClose,
}: {
  children: ReactNode;
  title: string;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-lg text-[var(--text)]">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}