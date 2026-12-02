"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { format } from "date-fns";
import {
  Archive,
  CheckCircle2,
  ChefHat,
  ChevronRight,
  ClipboardList,
  Clock3,
  DollarSign,
  Filter,
  Pencil,
  Printer,
  ReceiptText,
  Search,
  Trash2,
  Utensils,
} from "lucide-react";
import {
  calcBillingTotals,
  printKotReceipt,
  printOrderReceipt,
  printCustomerBill,
  type BillingOptions,
  type ReceiptRestaurant,
} from "@/lib/printReceipt";
import { PrintBillingDialog, type PrintWaiterOption } from "@/components/PrintBillingDialog";
import { toast } from "@/components/ToastProvider";
import { ErrorBlock } from "@/components/StateBlocks";
import { ApiError, apiJson } from "@/lib/api";
import {
  customerDisplayName,
  formatMoney,
  isReportedOrder,
  isWalkinCustomer,
  nextStatus,
  normalizeOrderStatus,
  ORDER_STATUSES,
  STATUS_LABELS,
  statusLabel,
  WALKIN_CUSTOMER_LABEL,
} from "@/lib/utils";

type OrderItem = {
  id: string;
  menuItemId: string | null;
  itemName: string;
  imageUrl: string | null;
  selectedOptions: string | null;
  quantity: number;
  unitPrice: number;
  subtotal: number;
};

type Order = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  specialRequest: string | null;
  status: string;
  orderType: string;
  total: number;
  discountTotal?: number;
  rewardPoints?: number | null;
  rewardName?: string | null;
  waiterId?: string | null;
  servedByName?: string | null;
  createdAt: string;
  table: { tableNumber: number };
  items: OrderItem[];
};

type TableRow = { id: string; tableNumber: number; active: boolean };

/** Recent Orders drops anything older than this window (records stay in the DB and in Reports). */
const RECENT_ORDERS_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function formatItemCustomization(raw: string | null) {
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const options = parsed as {
      variant?: unknown;
      addOns?: unknown;
      specialInstructions?: unknown;
    };
    const details: string[] = [];

    if (typeof options.variant === "string" && options.variant) {
      details.push(options.variant);
    }
    if (Array.isArray(options.addOns)) {
      for (const addOn of options.addOns) {
        if (
          addOn &&
          typeof addOn === "object" &&
          "name" in addOn &&
          typeof addOn.name === "string" &&
          addOn.name
        ) {
          details.push(addOn.name);
        }
      }
    }
    if (typeof options.specialInstructions === "string" && options.specialInstructions) {
      details.push(options.specialInstructions);
    }

    return details.join(" · ") || null;
  } catch {
    return null;
  }
}

function OrderItemImage({ imageUrl, itemName }: { imageUrl: string | null; itemName: string }) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative h-[60px] w-[60px] shrink-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-soft)]">
      {imageUrl && !failed ? (
        <Image
          src={imageUrl}
          alt={itemName}
          fill
          sizes="60px"
          unoptimized
          className="object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <div
          role="img"
          aria-label={`${itemName} image unavailable`}
          className="flex h-full w-full items-center justify-center text-[var(--text-dim)]"
        >
          <Utensils className="h-5 w-5" aria-hidden />
        </div>
      )}
    </div>
  );
}

function greetingFor(date: Date) {
  const hour = date.getHours();
  if (hour < 12) return "Good Morning";
  if (hour < 17) return "Good Afternoon";
  return "Good Evening";
}

function Spark({ color }: { color: string }) {
  return (
    <svg viewBox="0 0 80 28" className="h-8 w-20" aria-hidden>
      <path
        d="M2 22 C 12 18, 16 8, 26 12 S 42 24, 52 14 70 6, 78 10 L78 28 L2 28 Z"
        fill={color}
        opacity="0.14"
      />
      <path
        d="M2 22 C 12 18, 16 8, 26 12 S 42 24, 52 14 70 6, 78 10"
        fill="none"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity="0.85"
      />
    </svg>
  );
}

export function OrdersBoard() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<TableRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);
  const [orderToEdit, setOrderToEdit] = useState<Order | null>(null);
  const [orderToPrint, setOrderToPrint] = useState<Order | null>(null);
  const [printBusy, setPrintBusy] = useState(false);
  const [menuCategories, setMenuCategories] = useState<{ id: string; name: string; items: { id: string; name: string; price: number; available: boolean }[] }[]>([]);
  const [editCategory, setEditCategory] = useState("");
  const [editQty, setEditQty] = useState<Record<string, number>>({});
  const [editBusy, setEditBusy] = useState(false);
  const [orderTypeFilter, setOrderTypeFilter] = useState<"ALL" | "DINE_IN" | "TAKE_AWAY" | "RESERVATION">("ALL");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [restaurantInfo, setRestaurantInfo] = useState<ReceiptRestaurant | null>(null);
  const [waiters, setWaiters] = useState<PrintWaiterOption[]>([]);
  const [waitersLoading, setWaitersLoading] = useState(true);
  const [now, setNow] = useState(() => new Date());
  const [ordersTab, setOrdersTab] = useState<"all" | "reported">("all");
  const [printMenu, setPrintMenu] = useState<{ orderId: string; top: number; left: number } | null>(null);
  const [printingId, setPrintingId] = useState<string | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const fetchingRef = useRef(false);
  const orderMutationVersionRef = useRef(0);

  const fetchAll = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    let ordersOk = false;
    let message = "";
    try {
      try {
        const requestVersion = orderMutationVersionRef.current;
        const data = await apiJson<{ orders?: Order[] }>("/api/dashboard/orders", { cache: "no-store" });
        if (orderMutationVersionRef.current === requestVersion) {
          setOrders(data.orders ?? []);
        }
        ordersOk = true;
      } catch (e) {
        message = e instanceof Error ? e.message : "Could not load orders.";
      }
      // Secondary sources are best-effort: keep the last good data if they fail.
      try {
        const data = await apiJson<{ tables?: TableRow[] }>("/api/dashboard/tables", { cache: "no-store" });
        setTables(data.tables ?? []);
      } catch {
        /* keep stale tables */
      }
      try {
        const data = await apiJson<{
          categories?: {
            id: string;
            name: string;
            items: { id: string; name: string; price: number; available: boolean }[];
          }[];
        }>("/api/dashboard/categories", { cache: "no-store" });
        setMenuCategories(data.categories ?? []);
      } catch {
        /* keep stale menu categories */
      }

      setLoadError(ordersOk ? null : message);
    } finally {
      fetchingRef.current = false;
      setLoading(false);
      setRetrying(false);
    }
  }, []);

  function retryLoad() {
    setRetrying(true);
    void fetchAll();
  }

  useEffect(() => {
    const first = setTimeout(() => void fetchAll(), 0);
    const id = setInterval(fetchAll, 4000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [fetchAll]);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiJson<{
          restaurant?: { name: string; phone: string | null; address: string | null };
        }>("/api/dashboard/profile", { cache: "no-store" });
        if (!cancelled && data.restaurant) {
          setRestaurantInfo({
            name: data.restaurant.name,
            phone: data.restaurant.phone,
            address: data.restaurant.address,
          });
        }
      } catch {
        /* keep the default restaurant name if the profile cannot be read */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!search.trim()) return;
    function handleClickOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearch("");
        setSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiJson<{
          waiters?: (PrintWaiterOption & { active?: boolean })[];
        }>("/api/dashboard/waiters?range=all", { cache: "no-store" });
        if (cancelled) return;
        setWaiters(
          (data.waiters ?? [])
            .filter((waiter) => waiter.active !== false)
            .map((waiter) => ({ id: waiter.id, name: waiter.name }))
        );
      } catch {
        /* the print dialog blocks until waiter records are available */
      } finally {
        if (!cancelled) setWaitersLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function confirmPrintReceipt(options: BillingOptions, waiterId: string) {
    if (!orderToPrint) return;
    setPrintBusy(true);
    try {
      // Print existing order only — never POST/create. Optional waiter PATCH updates
      // the same row in place; it does not create or sync a new order elsewhere.
      let orderForPrint: Order = orderToPrint;
      if (waiterId) {
        const data = await apiJson<{ order: Order }>("/api/dashboard/orders", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: orderToPrint.id, waiterId }),
        });
        orderForPrint = data.order;
        void fetchAll();
      }
      await printOrderReceipt(orderForPrint, restaurantInfo ?? undefined, options);
      setOrderToPrint(null);
    } catch {
      toast.error("Printing failed. Try again.");
    } finally {
      setPrintBusy(false);
    }
  }

  /**
   * The print menu is rendered fixed to the viewport because the orders table
   * lives in an overflow container that would clip an absolutely positioned menu.
   */
  function togglePrintMenu(order: Order, anchor: HTMLElement) {
    if (printMenu?.orderId === order.id) {
      setPrintMenu(null);
      return;
    }
    const rect = anchor.getBoundingClientRect();
    const menuWidth = 224;
    const menuHeight = 104;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const openUpward = rect.bottom + menuHeight + 8 > window.innerHeight;
    const top = openUpward ? Math.max(8, rect.top - menuHeight - 6) : rect.bottom + 6;
    setPrintMenu({ orderId: order.id, top, left });
  }

  /** Print-only path: never creates, duplicates, or sends the order to another system. */
  async function printOrderDocument(order: Order, kind: "kot" | "bill") {
    setPrintMenu(null);
    if (printingId) return;
    setPrintingId(order.id);
    try {
      if (kind === "kot") {
        await printKotReceipt(order, restaurantInfo ?? undefined);
        toast.success(`KOT sent to the printer for ${order.orderNumber}.`);
      } else {
        await printCustomerBill(order, restaurantInfo ?? undefined);
        toast.success(`Customer bill sent to the printer for ${order.orderNumber}.`);
      }
    } catch {
      toast.error("Printing failed. Try again.");
    } finally {
      setPrintingId(null);
    }
  }

  useEffect(() => {
    if (!printMenu) return;
    const close = () => setPrintMenu(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [printMenu]);

  const todayOrders = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return orders.filter((o) => new Date(o.createdAt) >= start);
  }, [orders]);

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const s of ORDER_STATUSES) map[s] = 0;
    for (const o of todayOrders) {
      const status = normalizeOrderStatus(o.status);
      if (status in map) map[status] += 1;
    }
    return map;
  }, [todayOrders]);

  const todayRevenue = useMemo(
    () => todayOrders.reduce((sum, o) => sum + o.total, 0),
    [todayOrders]
  );

  const pendingOrders = useMemo(
    () =>
      orders
        .filter((order) => normalizeOrderStatus(order.status) === "NEW")
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [orders]
  );
  const activeOrder = pendingOrders[0] ?? null;

  const filtered = useMemo(() => {
    // Recent Orders only shows the last 12 hours; older orders remain in Reports.
    const cutoff = now.getTime() - RECENT_ORDERS_MAX_AGE_MS;
    let list = orders.filter((o) => new Date(o.createdAt).getTime() >= cutoff);
    if (orderTypeFilter !== "ALL") {
      list = list.filter((o) => o.orderType === orderTypeFilter);
    }
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.customerPhone ?? "").toLowerCase().includes(q) ||
        (o.customerEmail ?? "").toLowerCase().includes(q) ||
        (o.specialRequest ?? "").toLowerCase().includes(q) ||
        (o.servedByName ?? "").toLowerCase().includes(q) ||
        String(o.table.tableNumber).includes(q) ||
        o.status.toLowerCase().includes(q) ||
        statusLabel(o.status).toLowerCase().includes(q) ||
        o.items.some((item) => item.itemName.toLowerCase().includes(q))
    );
  }, [orders, search, orderTypeFilter, now]);

  const visibleOrders = useMemo(() => {
    const matchesTab = (status: string) => {
      // Reported covers every accepted order, including the legacy COMPLETED rows.
      if (ordersTab === "reported") return isReportedOrder(normalizeOrderStatus(status));
      return true;
    };
    return filtered
      .filter((order) => matchesTab(order.status))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [filtered, ordersTab]);

  const searchQ = search.trim().toLowerCase();
  const searchResults = useMemo(() => {
    if (!searchQ) return null;
    const matchedOrders = filtered.slice(0, 5);
    const matchedTables = tables.filter((t) => String(t.tableNumber).includes(searchQ)).slice(0, 5);
    const allMenuItems = menuCategories.flatMap((c) => c.items.map((i) => ({ ...i, categoryName: c.name })));
    const matchedMenu = allMenuItems.filter((i) => i.name.toLowerCase().includes(searchQ)).slice(0, 5);
    return { orders: matchedOrders, tables: matchedTables, menu: matchedMenu, totalMatches: matchedOrders.length + matchedTables.length + matchedMenu.length };
  }, [filtered, tables, menuCategories, searchQ]);

  async function advanceStatus(orderId: string) {
    if (updatingId === orderId) return;
    setUpdatingId(orderId);
    try {
      const data = await apiJson<{ order: Order }>("/api/dashboard/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, advance: true }),
      });
      orderMutationVersionRef.current += 1;
      setOrders((prev) => prev.map((order) => (order.id === orderId ? data.order : order)));
      return data.order;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update the order status.");
      return null;
    } finally {
      setUpdatingId(null);
    }
  }

  /**
   * Accept a new order: advance it (which records it in Reports) and immediately
   * generate the KOT + Bill via the print dialog. Completing never gates reporting.
   */
  async function acceptOrder(order: Order) {
    const updated = await advanceStatus(order.id);
    if (!updated) return;
    toast.success(`Order ${order.orderNumber} accepted & saved to Reports.`);
    setOrderToPrint(updated);
  }

  async function saveOrderToReports(order: Order) {
    if (order.status !== "COMPLETED") return;
    if (updatingId === order.id) return;
    setUpdatingId(order.id);
    try {
      const data = await apiJson<{ order: Order }>("/api/dashboard/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, status: "REPORTED" }),
      });
      orderMutationVersionRef.current += 1;
      setOrders((prev) => prev.map((item) => (item.id === order.id ? data.order : item)));
      toast.success(`Order ${order.orderNumber} saved to Reports.`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not save the order to Reports.");
    } finally {
      setUpdatingId(null);
    }
  }

  async function deleteOrder() {
    if (!orderToDelete) return;

    const orderId = orderToDelete.id;
    if (deletingId) return;
    const orderNumber = orderToDelete.orderNumber;
    setDeletingId(orderId);
    try {
      await apiJson(`/api/dashboard/orders?id=${encodeURIComponent(orderId)}`, {
        method: "DELETE",
      });

      orderMutationVersionRef.current += 1;
      setOrders((prev) => prev.filter((order) => order.id !== orderId));
      toast.success(`Order ${orderNumber} deleted.`);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not delete the order.");
    } finally {
      setDeletingId(null);
      setOrderToDelete(null);
    }
  }

  async function openEditOrder(order: Order) {
    setOrderToEdit(order);
    setEditCategory("");
    setEditQty({});
    setEditBusy(false);
    if (menuCategories.length === 0) {
      try {
        const data = await apiJson<{
          categories?: typeof menuCategories;
        }>("/api/dashboard/categories", { cache: "no-store" });
        const cats = (data.categories ?? []) as typeof menuCategories;
        setMenuCategories(cats);
        if (cats.length > 0) setEditCategory(cats[0].id);
      } catch {
        /* menu list stays empty until the next successful refresh */
      }
    } else if (menuCategories.length > 0 && !editCategory) {
      setEditCategory(menuCategories[0].id);
    }
  }

  async function addMenuItem(menuItemId: string) {
    if (!orderToEdit) return;
    if (editBusy) return;
    setEditBusy(true);
    try {
      const qty = Math.max(1, editQty[menuItemId] ?? 1);
      const data = await apiJson<{ order: Order }>("/api/dashboard/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: orderToEdit.id, addItem: { menuItemId, quantity: qty } }),
      });
      orderMutationVersionRef.current += 1;
      setOrders((prev) => prev.map((o) => (o.id === orderToEdit.id ? data.order : o)));
      setOrderToEdit(data.order);
      setEditQty((prev) => ({ ...prev, [menuItemId]: 1 }));
      toast.success("Item added");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not add the item.");
    } finally {
      setEditBusy(false);
    }
  }

  async function removeOrderItem(orderItemId: string) {
    if (!orderToEdit) return;
    if (editBusy) return;
    setEditBusy(true);
    try {
      const data = await apiJson<{ order: Order }>("/api/dashboard/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: orderToEdit.id, removeItemId: orderItemId }),
      });
      orderMutationVersionRef.current += 1;
      setOrders((prev) => prev.map((o) => (o.id === orderToEdit.id ? data.order : o)));
      setOrderToEdit(data.order);
      toast.success("Item removed");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not remove the item.");
    } finally {
      setEditBusy(false);
    }
  }

  async function updateOrderItemQty(orderItemId: string, quantity: number) {
    if (!orderToEdit) return;
    if (quantity < 1) return removeOrderItem(orderItemId);
    if (editBusy) return;
    setEditBusy(true);
    try {
      const data = await apiJson<{ order: Order }>("/api/dashboard/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: orderToEdit.id, updateItemQty: { orderItemId, quantity } }),
      });
      orderMutationVersionRef.current += 1;
      setOrders((prev) => prev.map((o) => (o.id === orderToEdit.id ? data.order : o)));
      setOrderToEdit(data.order);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not update the item quantity.");
    } finally {
      setEditBusy(false);
    }
  }

  const completedCount = (counts.COMPLETED ?? 0) + (counts.REPORTED ?? 0);
  const restaurantName = restaurantInfo?.name || "Cafe Foodizo";
  const kpi = [
    {
      label: "Total Orders",
      value: String(todayOrders.length),
      icon: ClipboardList,
      accent: "var(--gold)",
      iconTone: "bg-[var(--gold-soft)] text-[var(--gold-dim)]",
      wash: "from-[var(--bg-card)] to-[var(--bg-elevated)]",
      sub: "Today",
    },
    {
      label: "Today's Revenue",
      value: formatMoney(todayRevenue),
      icon: DollarSign,
      accent: "var(--navy-mid)",
      iconTone: "bg-[var(--bg-soft)] text-[var(--navy-mid)]",
      wash: "from-[var(--bg-card)] to-[var(--bg-elevated)]",
      sub: "From today's orders",
    },
    {
      label: "Active / New",
      value: `${pendingOrders.length} / ${counts.NEW ?? 0}`,
      icon: ChefHat,
      accent: "var(--info)",
      iconTone: "bg-[var(--info)]/12 text-[var(--info)]",
      wash: "from-[var(--bg-card)] to-[var(--bg-elevated)]",
      sub: "In queue · awaiting today",
    },
    {
      label: "Reported",
      value: String(completedCount),
      icon: Archive,
      accent: "var(--success)",
      iconTone: "bg-[var(--success)]/12 text-[var(--success)]",
      wash: "from-[var(--bg-card)] to-[var(--bg-elevated)]",
      sub: "Accepted and in Reports",
    },
  ];
  const activeFilterCount = orderTypeFilter === "ALL" ? 0 : 1;

  return (
    <div className="space-y-6">
      <PrintBillingDialog
        open={!!orderToPrint}
        order={orderToPrint ?? { orderNumber: "", customerName: "", total: 0, createdAt: new Date(), items: [] }}
        busy={printBusy}
        waiters={waiters}
        waitersLoading={waitersLoading}
        initialWaiterId={orderToPrint?.waiterId ?? null}
        onCancel={() => {
          if (!printBusy) setOrderToPrint(null);
        }}
        onConfirm={(options, waiterId) => void confirmPrintReceipt(options, waiterId)}
      />
      {printMenu && (() => {
        const menuOrder = visibleOrders.find((item) => item.id === printMenu.orderId);
        if (!menuOrder) return null;
        return (
          <>
            <button
              type="button"
              aria-label="Close print options"
              onClick={() => setPrintMenu(null)}
              className="fixed inset-0 z-[70] cursor-default"
            />
            <div
              role="menu"
              aria-label={`Print options for order ${menuOrder.orderNumber}`}
              className="fixed z-[71] w-56 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-1.5 shadow-2xl"
              style={{ top: printMenu.top, left: printMenu.left }}
            >
              <p className="px-2.5 pb-1.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-dim)]">
                Print #{menuOrder.orderNumber}
              </p>
              <button
                type="button"
                role="menuitem"
                onClick={() => void printOrderDocument(menuOrder, "kot")}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-sm text-[var(--text)] transition hover:bg-[var(--bg-soft)]"
              >
                <ChefHat className="h-4 w-4 shrink-0 text-[var(--gold-dim)]" />
                <span className="min-w-0">
                  <b className="block font-medium">KOT</b>
                  <small className="block text-[11px] text-[var(--text-muted)]">Kitchen ticket, no prices</small>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => void printOrderDocument(menuOrder, "bill")}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-sm text-[var(--text)] transition hover:bg-[var(--bg-soft)]"
              >
                <ReceiptText className="h-4 w-4 shrink-0 text-[var(--gold-dim)]" />
                <span className="min-w-0">
                  <b className="block font-medium">Customer Bill</b>
                  <small className="block text-[11px] text-[var(--text-muted)]">Full bill with GST and total</small>
                </span>
              </button>
            </div>
          </>
        );
      })()}
      {orderToDelete && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--danger)]">Delete order</p>
            <h3 className="mt-3 text-xl font-semibold text-[var(--text)]">{orderToDelete.orderNumber}</h3>
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              Are you sure you want to remove this order for <span className="font-medium text-[var(--text)]">{orderToDelete.customerName}</span>?
            </p>
            <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3 text-sm text-[var(--text)]">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[var(--text-muted)]">Table</span>
                <span>
                  {isWalkinCustomer(orderToDelete.customerName)
                    ? "—"
                    : orderToDelete.table.tableNumber}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="text-[var(--text-muted)]">Total</span>
                <span className="font-semibold text-[var(--gold-bright)]">{formatMoney(orderToDelete.total)}</span>
              </div>
            </div>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => setOrderToDelete(null)}
                className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg-card)] py-2.5 text-sm font-medium text-[var(--text)] transition hover:bg-[var(--bg-soft)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={deleteOrder}
                disabled={deletingId === orderToDelete.id}
                className="flex-1 rounded-lg bg-[var(--danger)] py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
              >
                {deletingId === orderToDelete.id ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {orderToEdit && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] shadow-2xl">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--gold-dim)]">Edit Order</p>
                <h3 className="text-lg font-semibold text-[var(--text)]">
                  {orderToEdit.orderNumber}
                  {!isWalkinCustomer(orderToEdit.customerName) && (
                    <span className="ml-2 text-sm font-normal text-[var(--text-muted)]">
                      Table {orderToEdit.table.tableNumber}
                    </span>
                  )}
                </h3>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setOrderToEdit(null)}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-muted)] transition hover:bg-[var(--bg-soft)] hover:text-[var(--text)]"
                >
                  Done
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">
              {/* Left: Current items */}
              <div className="flex flex-1 flex-col overflow-hidden border-r border-[var(--border)] p-4 md:w-1/2">
                <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">Current Items</h4>
                <div className="flex-1 space-y-2 overflow-y-auto">
                  {orderToEdit.items.length === 0 && (
                    <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-6 text-center text-xs text-[var(--text-dim)]">
                      No items in this order
                    </p>
                  )}
                  {orderToEdit.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-[var(--text)]">{item.itemName}</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {formatMoney(item.unitPrice)} × {item.quantity}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={editBusy}
                          onClick={() => updateOrderItemQty(item.id, item.quantity - 1)}
                          className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border)] text-xs text-[var(--text-muted)] transition hover:border-[var(--gold)] hover:text-[var(--gold-dim)] disabled:opacity-50"
                        >
                          −
                        </button>
                        <span className="w-6 text-center text-xs tabular-nums text-[var(--text)]">{item.quantity}</span>
                        <button
                          type="button"
                          disabled={editBusy}
                          onClick={() => updateOrderItemQty(item.id, item.quantity + 1)}
                          className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border)] text-xs text-[var(--text-muted)] transition hover:border-[var(--gold)] hover:text-[var(--gold-dim)] disabled:opacity-50"
                        >
                          +
                        </button>
                        <button
                          type="button"
                          disabled={editBusy}
                          onClick={() => removeOrderItem(item.id)}
                          className="ml-1 flex h-6 w-6 items-center justify-center rounded-md border border-[var(--danger)]/30 text-xs text-[var(--danger)] transition hover:bg-[var(--danger)]/10 disabled:opacity-50"
                        >
                          ×
                        </button>
                      </div>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-[var(--gold-bright)]">
                        {formatMoney(item.subtotal)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-[var(--border)] pt-3">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">Order Total</span>
                  <span className="text-lg font-bold text-[var(--gold-bright)]">{formatMoney(orderToEdit.total)}</span>
                </div>
              </div>

              {/* Right: Menu to add */}
              <div className="flex flex-1 flex-col overflow-hidden p-4 md:w-1/2">
                <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">Add from Menu</h4>
                {/* Category tabs */}
                <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto pb-1">
                  {menuCategories.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setEditCategory(cat.id)}
                      className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                        editCategory === cat.id
                          ? "bg-[var(--gold)]/15 text-[var(--gold-dim)] ring-1 ring-[var(--gold)]/40"
                          : "border border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--gold)]/50 hover:text-[var(--gold-dim)]"
                      }`}
                    >
                      {cat.name}
                    </button>
                  ))}
                </div>
                {/* Menu items */}
                <div className="flex-1 space-y-2 overflow-y-auto">
                  {menuCategories
                    .find((c) => c.id === editCategory)
                    ?.items.filter((i) => i.available)
                    .map((item) => {
                      const inOrder = orderToEdit.items.find((oi) => oi.menuItemId === item.id);
                      const qty = editQty[item.id] ?? 1;
                      return (
                        <div
                          key={item.id}
                          className={`flex items-center gap-3 rounded-lg border px-3 py-2 transition ${
                            inOrder
                              ? "border-[var(--success)]/40 bg-[var(--success)]/5"
                              : "border-[var(--border)] bg-[var(--bg-elevated)]"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm text-[var(--text)]">{item.name}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">{formatMoney(item.price)}</p>
                          </div>
                          {inOrder && (
                            <span className="rounded-full bg-[var(--success)]/15 px-2 py-0.5 text-[10px] font-bold text-[var(--success)]">
                              ×{inOrder.quantity} in order
                            </span>
                          )}
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={editBusy}
                              onClick={() => setEditQty((prev) => ({ ...prev, [item.id]: Math.max(1, (prev[item.id] ?? 1) - 1) }))}
                              className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border)] text-xs text-[var(--text-muted)] transition hover:border-[var(--gold)] hover:text-[var(--gold-dim)] disabled:opacity-50"
                            >
                              −
                            </button>
                            <span className="w-6 text-center text-xs tabular-nums text-[var(--text)]">{qty}</span>
                            <button
                              type="button"
                              disabled={editBusy}
                              onClick={() => setEditQty((prev) => ({ ...prev, [item.id]: (prev[item.id] ?? 1) + 1 }))}
                              className="flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border)] text-xs text-[var(--text-muted)] transition hover:border-[var(--gold)] hover:text-[var(--gold-dim)] disabled:opacity-50"
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={editBusy}
                            onClick={() => addMenuItem(item.id)}
                            className="rounded-lg bg-[var(--gold)] px-3 py-1.5 text-[11px] font-bold text-[var(--on-gold)] transition hover:brightness-110 disabled:opacity-50"
                          >
                            Add
                          </button>
                        </div>
                      );
                    })}
                  {menuCategories.find((c) => c.id === editCategory)?.items.filter((i) => i.available).length === 0 && (
                    <p className="rounded-xl border border-dashed border-[var(--border)] px-3 py-6 text-center text-xs text-[var(--text-dim)]">
                      No items in this category
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className={`grid items-start gap-6 ${activeOrder ? "xl:grid-cols-[minmax(0,1fr)_368px]" : ""}`}>
        <div className="min-w-0 space-y-6">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(220px,0.72fr)_minmax(280px,1fr)]">
        <div className="flex min-w-0 flex-col justify-center">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text)] sm:text-3xl">
            {greetingFor(now)}, {restaurantName}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Live orders and kitchen status for {restaurantName}.
          </p>
        </div>

        <div className="ui-card flex items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-xs font-medium text-[var(--text-muted)]">{format(now, "EEE, d MMM yyyy")}</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[var(--text)] sm:text-3xl">
              {format(now, "hh:mm a")}
            </p>
          </div>
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--gold)]/20 text-[var(--gold-bright)]">
            <Clock3 className="h-6 w-6" />
          </span>
        </div>

        <div className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--glass-strong)] px-5 py-3 shadow-[var(--shadow)] backdrop-blur-sm">
          <div className="min-w-0">
            <p className="truncate font-display text-lg font-bold text-[var(--text)]">{restaurantName}</p>
            <p className="mt-0.5 text-sm text-[var(--text-muted)]">Cafe Foodizo POS</p>
          </div>
          <Image
            src="/logo.png"
            alt="Lexcore Solutions"
            width={64}
            height={64}
            className="h-14 w-14 shrink-0 rounded-xl bg-[var(--bg)] object-contain p-0.5"
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpi.map((card) => {
          const Icon = card.icon;
          return (
            <article
              key={card.label}
              className={`ui-card ui-card-accent overflow-hidden bg-gradient-to-br ${card.wash} p-5`}
            >
              <div className="flex items-center justify-between gap-3 pl-2">
                <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${card.iconTone}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <Spark color={card.accent} />
              </div>
              <p className="mt-4 text-sm text-[var(--text-muted)]">{card.label}</p>
              <p className="mt-1 text-3xl font-bold leading-none tabular-nums text-[var(--text)]">{card.value}</p>
              <p className="mt-3 text-sm font-medium text-[var(--gold-dim)]">{card.sub}</p>
            </article>
          );
        })}
      </div>

      <section className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] shadow-[var(--shadow)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--bg-elevated)]/80 px-4 py-4 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-2 font-display text-lg font-bold text-[var(--navy)]">Recent Orders</h2>
            {([
              { key: "all", label: "All Orders" },
              { key: "reported", label: "Reported" },
            ] as const).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setOrdersTab(tab.key)}
                aria-pressed={ordersTab === tab.key}
                className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                  ordersTab === tab.key
                    ? "bg-[var(--gold)] text-[var(--on-gold)] shadow-sm"
                    : "bg-[var(--bg-card)] text-[var(--text-muted)] hover:bg-[var(--bg-soft)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {searchOpen && (
              <div ref={searchRef} className="relative w-[min(65vw,280px)]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-dim)]" />
                <input
                  autoFocus
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search orders, tables, menu..."
                  aria-label="Search orders, tables, and menu"
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-card)] py-2 pl-9 pr-3 text-sm text-[var(--text)] outline-none focus:border-[var(--gold)]"
                />
                {searchResults && (
                  <div className="absolute right-0 top-full z-30 mt-2 max-h-[60vh] w-[min(90vw,360px)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-3 shadow-xl">
                    {searchResults.orders.map((order) => (
                      <div key={order.id} className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-2 py-2 last:border-0">
                        <span className="truncate text-sm text-[var(--text)]">{order.orderNumber} · {order.customerName}</span>
                        <span className="shrink-0 text-xs text-[var(--text-muted)]">{statusLabel(order.status)}</span>
                      </div>
                    ))}
                    {searchResults.tables.map((table) => (
                      <div key={table.id} className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-2 py-2 last:border-0">
                        <span className="text-sm text-[var(--text)]">Table {table.tableNumber}</span>
                        <span className="text-xs text-[var(--text-muted)]">{table.active ? "Active" : "Inactive"}</span>
                      </div>
                    ))}
                    {searchResults.menu.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-2 py-2 last:border-0">
                        <span className="truncate text-sm text-[var(--text)]">{item.name} · {item.categoryName}</span>
                        <span className="shrink-0 text-xs text-[var(--text-muted)]">{formatMoney(item.price)}</span>
                      </div>
                    ))}
                    {searchResults.totalMatches === 0 && (
                      <p className="p-2 text-sm text-[var(--text-muted)]">No matching orders, tables, or menu items.</p>
                    )}
                  </div>
                )}
              </div>
            )}
            {!searchOpen && (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Open search"
                title="Search"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text-muted)] transition hover:border-[var(--gold)] hover:text-[var(--gold-dim)]"
              >
                <Search className="h-4 w-4" />
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setFilterOpen((open) => !open)}
                aria-label="Filter orders"
                aria-expanded={filterOpen}
                className="flex h-10 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-[var(--text-muted)] transition hover:border-[var(--gold)] hover:text-[var(--gold-dim)]"
              >
                <Filter className="h-4 w-4" />
                {activeFilterCount > 0 && (
                  <span className="text-xs font-semibold tabular-nums">{activeFilterCount}</span>
                )}
              </button>
              {filterOpen && (
                <div className="absolute right-0 top-full z-20 mt-2 w-44 rounded-xl border border-[var(--border)] bg-[var(--bg-card)] p-2 shadow-xl">
                  {([
                    { key: "ALL", label: "All order types" },
                    { key: "DINE_IN", label: "Dine In" },
                    { key: "TAKE_AWAY", label: "Take Away" },
                    { key: "RESERVATION", label: "Reservation" },
                  ] as const).map((filter) => (
                    <button
                      key={filter.key}
                      type="button"
                      onClick={() => {
                        setOrderTypeFilter(filter.key);
                        setFilterOpen(false);
                      }}
                      aria-pressed={orderTypeFilter === filter.key}
                      className={`block w-full rounded-lg px-3 py-2 text-left text-sm transition ${
                        orderTypeFilter === filter.key
                          ? "bg-[var(--gold)]/15 font-semibold text-[var(--gold-dim)]"
                          : "text-[var(--text-muted)] hover:bg-[var(--bg-soft)]"
                      }`}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {!loading && loadError && orders.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--danger)]/25 bg-[var(--danger)]/[0.06] px-5 py-2 text-xs text-[var(--danger)]">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={retryLoad}
              disabled={retrying}
              className="rounded-lg border border-[var(--danger)]/40 px-2 py-1 font-semibold transition hover:bg-[var(--danger)]/10 disabled:opacity-50"
            >
              {retrying ? "Retrying…" : "Retry"}
            </button>
          </div>
        )}

        {loading ? (
          <p className="px-5 py-12 text-center text-sm text-[var(--text-muted)]">Loading orders...</p>
        ) : loadError && orders.length === 0 ? (
          <div className="px-5 py-8">
            <ErrorBlock message={loadError} onRetry={retryLoad} retrying={retrying} />
          </div>
        ) : visibleOrders.length === 0 ? (
          <p className="px-5 py-12 text-center text-sm text-[var(--text-muted)]">
            {search || orderTypeFilter !== "ALL" || ordersTab !== "all"
              ? "No orders match these filters."
              : "No orders yet today."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left">
              <thead className="bg-[var(--bg-elevated)] text-xs uppercase tracking-wide text-[var(--text-dim)]">
                <tr>
                  <th className="px-5 py-4 font-medium">Order ID</th>
                  <th className="px-4 py-4 font-medium">Table / Customer</th>
                  <th className="px-4 py-4 font-medium">Items</th>
                  <th className="px-4 py-4 font-medium">Total</th>
                  <th className="px-4 py-4 font-medium">Status</th>
                  <th className="px-4 py-4 font-medium">Time</th>
                  <th className="px-5 py-4 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleOrders.map((order) => {
                  const isWalkingCustomer = isWalkinCustomer(order.customerName);
                  const isReservation = order.orderType === "RESERVATION";
                  const isTakeAway =
                    !isReservation && (order.orderType === "TAKE_AWAY" || isWalkingCustomer);
                  const reservationRoom =
                    isReservation && order.specialRequest
                      ? order.specialRequest.match(/^Reservation · (.+)$/m)?.[1]?.trim() ?? null
                      : null;
                  const statusStyles: Record<string, string> = {
                    NEW: "bg-[var(--gold)]/15 text-[var(--gold-bright)]",
                    COMPLETED: "bg-[var(--success)]/15 text-[var(--success)]",
                    REPORTED: "bg-[var(--gold-dim)]/20 text-[var(--champagne)]",
                  };
                  const currentStatus = normalizeOrderStatus(order.status);
                  const statusClass = statusStyles[currentStatus] ?? "bg-[var(--bg-soft)] text-[var(--text-muted)]";
                  const label = statusLabel(order.status);
                  const itemSummary = order.items
                    .slice(0, 2)
                    .map((item) => `${item.itemName} ×${item.quantity}`)
                    .join(", ");
                  const itemCount = order.items.reduce((total, item) => total + item.quantity, 0);
                  const isBusy = updatingId === order.id || deletingId === order.id;
                  const next = nextStatus(order.status);
                  const advanceLabel = next ? STATUS_LABELS[next] : "";

                  return (
                    <tr key={order.id} className="border-t border-[var(--border)] transition hover:bg-[var(--bg-elevated)]/70">
                      <td className="whitespace-nowrap px-5 py-4 font-display font-bold text-[var(--gold-bright)]">
                        #{order.orderNumber}
                      </td>
                      <td className="px-4 py-4">
                        <div className="inline-flex rounded-lg bg-[var(--gold)]/15 px-2.5 py-1 text-xs font-bold text-[var(--gold-bright)]">
                          {isReservation
                            ? "Reservation"
                            : isTakeAway
                              ? "Take Away"
                              : `T${String(order.table.tableNumber).padStart(2, "0")}`}
                        </div>
                        {isReservation && reservationRoom ? (
                          <p className="mt-1 max-w-48 break-words text-[11px] font-medium text-[var(--champagne)]">
                            {reservationRoom}
                          </p>
                        ) : null}
                        <p className="mt-1 max-w-48 break-words text-xs text-[var(--text-muted)]">
                          {isWalkingCustomer ? WALKIN_CUSTOMER_LABEL : order.customerName}
                        </p>
                        {order.servedByName ? (
                          <p className="mt-0.5 max-w-40 truncate text-[11px] text-[var(--text-dim)]">
                            Waiter: {order.servedByName}
                          </p>
                        ) : null}
                      </td>
                      <td className="max-w-[260px] px-4 py-4">
                        <p className="truncate text-sm font-medium text-[var(--text)]" title={itemSummary}>
                          {itemSummary || "No items"}
                        </p>
                        <p className="mt-1 text-xs text-[var(--text-muted)]">
                          {itemCount} {itemCount === 1 ? "item" : "items"}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-sm font-bold tabular-nums text-[var(--text)]">
                        {formatMoney(order.total)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-4">
                        <div className="inline-flex items-center gap-1">
                          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${statusClass}`}>
                            <span className="h-2 w-2 rounded-full bg-current opacity-60" />
                            {label}
                          </span>
                          {next && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void advanceStatus(order.id)}
                              aria-label={`Mark ${order.orderNumber} as ${advanceLabel}`}
                              title={`Mark as ${advanceLabel}`}
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-[var(--bg-soft)] hover:text-[var(--text)] disabled:opacity-50"
                            >
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          )}
                          {order.status === "COMPLETED" && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void saveOrderToReports(order)}
                              aria-label={`Save ${order.orderNumber} to Reports`}
                              title="Save to Reports"
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-[var(--bg-soft)] hover:text-[var(--text)] disabled:opacity-50"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-4 text-sm tabular-nums text-[var(--text)]">
                        {format(new Date(order.createdAt), "h:mm a")}
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={(event) => togglePrintMenu(order, event.currentTarget)}
                            aria-label={`Print order ${order.orderNumber}`}
                            aria-haspopup="menu"
                            aria-expanded={printMenu?.orderId === order.id}
                            title="Print KOT or Bill"
                            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--text-muted)] transition hover:border-[var(--gold)] hover:text-[var(--gold-dim)] disabled:opacity-50"
                          >
                            <Printer className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void openEditOrder(order)}
                            aria-label={`Edit order ${order.orderNumber}`}
                            title="Edit"
                            className="flex h-10 items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 text-sm font-medium text-[var(--text-muted)] transition hover:border-[var(--gold)] hover:text-[var(--gold-dim)] disabled:opacity-50"
                          >
                            <Pencil className="h-4 w-4" /> Edit
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setOrderToDelete(order)}
                            aria-label={`Delete order ${order.orderNumber}`}
                            title="Delete"
                            className="flex h-10 items-center gap-1.5 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/10 px-3 text-sm font-medium text-[var(--danger)] transition hover:border-[var(--danger)]/50 disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </div>
        {activeOrder && (
          <aside
            aria-label={`New order ${activeOrder.orderNumber} details`}
            className="flex max-h-[calc(100dvh-2rem)] min-w-0 flex-col overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4 text-[var(--text)] shadow-[var(--shadow)] sm:p-5 xl:sticky xl:top-4"
          >
            <div className="shrink-0">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  New Order{pendingOrders.length > 1 ? ` · ${pendingOrders.length} pending` : ""}
                </p>
                <span className="shrink-0 rounded-full border border-[var(--border)] bg-[var(--bg-soft)] px-3 py-1 text-xs font-semibold text-[var(--gold-dim)]">
                  New
                </span>
              </div>
              <h2 className="mt-3 break-words font-display text-2xl font-bold">
                #{activeOrder.orderNumber}
              </h2>
              <p className="mt-2 text-sm text-[var(--text-muted)]">
                {isWalkinCustomer(activeOrder.customerName)
                  ? "Take Away"
                  : `Table ${String(activeOrder.table.tableNumber).padStart(2, "0")}`}
                {" · "}
                {format(new Date(activeOrder.createdAt), "h:mm a")}
              </p>
              <p className="mt-1 break-words text-xs text-[var(--text-dim)]">
                {customerDisplayName(activeOrder.customerName)}
              </p>
              <h3 className="mt-4 text-sm font-semibold text-[var(--text)]">Items</h3>
            </div>

            <div className="mt-3 max-h-[19rem] min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
              {activeOrder.items.map((item) => {
                const customization = formatItemCustomization(item.selectedOptions);
                return (
                  <div key={item.id} className="flex min-w-0 items-start gap-3 border-b border-[var(--border)] pb-3 last:border-0 last:pb-0">
                    <OrderItemImage imageUrl={item.imageUrl} itemName={item.itemName} />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-medium text-[var(--text)]">{item.itemName}</p>
                      {customization && (
                        <p className="mt-1 break-words text-xs text-[var(--text-dim)]">{customization}</p>
                      )}
                      <p className="mt-1 text-xs text-[var(--text-muted)]">
                        {formatMoney(item.unitPrice)} × {item.quantity}
                      </p>
                    </div>
                    <span className="shrink-0 whitespace-nowrap pt-0.5 text-sm font-semibold tabular-nums text-[var(--text)]">
                      {formatMoney(item.subtotal)}
                    </span>
                  </div>
                );
              })}
              {activeOrder.items.length === 0 && (
                <p className="text-sm text-[var(--text-muted)]">No items in this order.</p>
              )}
            </div>

            <div className="shrink-0">
            {(() => {
              // The very calculator the printed bill runs, so this summary and the
              // receipt can never disagree on subtotal, discount, points, tax or total.
              const billing = calcBillingTotals(
                activeOrder.items.reduce((sum, item) => sum + item.subtotal, 0),
                undefined,
                activeOrder
              );
              return (
                <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-4 text-sm">
                  <div className="flex items-center justify-between gap-3 text-[var(--text-muted)]">
                    <span>Subtotal</span>
                    <span className="shrink-0 tabular-nums">{formatMoney(billing.subtotal)}</span>
                  </div>
                  {billing.discountAmount > 0 && (
                    <div className="flex items-center justify-between gap-3 text-[var(--success)]">
                      <span>
                        {billing.rewardName || "Discount"}
                        {billing.discountPercent > 0 ? ` (${billing.discountPercent}%)` : ""}
                      </span>
                      <span className="shrink-0 tabular-nums">−{formatMoney(billing.discountAmount)}</span>
                    </div>
                  )}
                  {billing.rewardPoints > 0 && (
                    <div className="flex items-center justify-between gap-3 text-[var(--text-dim)]">
                      <span>Points redeemed</span>
                      <span className="shrink-0 tabular-nums">{billing.rewardPoints} pts</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 text-[var(--text-muted)]">
                    <span>Tax ({billing.gstPercent}%)</span>
                    <span className="shrink-0 tabular-nums">{formatMoney(billing.gstAmount)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3 text-base font-bold">
                    <span>Total</span>
                    <span className="shrink-0 tabular-nums text-[var(--gold-dim)]">{formatMoney(billing.grandTotal)}</span>
                  </div>
                </div>
              );
            })()}

            <button
              type="button"
              onClick={() => void acceptOrder(activeOrder)}
              disabled={updatingId === activeOrder.id}
              className="btn-primary mt-4 w-full py-3 disabled:cursor-wait"
            >
              <CheckCircle2 className="h-4 w-4" />
              {updatingId === activeOrder.id ? "Accepting…" : "Accept Order · KOT & Bill"}
            </button>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
