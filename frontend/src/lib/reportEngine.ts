import type { Prisma } from "@prisma/client";
import { calcBillingTotals } from "@/lib/printReceipt";
import { customerDisplayName, isWalkinCustomer, normalizeOrderStatus, statusLabel } from "@/lib/utils";

/* ------------------------------------------------------------------ *
 * Business calendar
 *
 * Vercel runs in UTC but the café trades on Pakistan Standard Time
 * (UTC+05:00, no DST). Every "day" and "hour" in a report is a BUSINESS
 * day/hour: without this shift the Daily filter silently returned the
 * previous trading day between 00:00–05:00 PKT, and the Hourly chart was
 * displaced by five hours (an 18:00 close was drawn as 13:00).
 * ------------------------------------------------------------------ */

export const BUSINESS_TZ_OFFSET_MINUTES = 300;
export const BUSINESS_TZ_LABEL = "PKT (UTC+05:00)";

const TZ_OFFSET_MS = BUSINESS_TZ_OFFSET_MINUTES * 60_000;
const DAY_MS = 86_400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Longest custom range we will bucket day-by-day (2 years). */
export const MAX_RANGE_DAYS = 730;

export function isDayString(value: string): boolean {
  return DAY_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`));
}

/** Business calendar date (`YYYY-MM-DD`) of an instant. */
export function dayKey(d: Date): string {
  return new Date(d.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);
}

/** First millisecond of a business day, as a real instant. */
export function startOfDay(s: string): Date {
  return new Date(Date.parse(`${s}T00:00:00.000Z`) - TZ_OFFSET_MS);
}

/** Last millisecond of a business day, as a real instant. */
export function endOfDay(s: string): Date {
  return new Date(startOfDay(s).getTime() + DAY_MS - 1);
}

/** Hour of the day (0–23) in business time — drives the hourly chart. */
export function businessHour(d: Date): number {
  return (d.getUTCHours() + BUSINESS_TZ_OFFSET_MINUTES / 60) % 24;
}

export function rangeDays(fromDay: string, toDay: string): number {
  const span = Date.parse(`${toDay}T00:00:00.000Z`) - Date.parse(`${fromDay}T00:00:00.000Z`);
  return Math.floor(span / DAY_MS) + 1;
}

export type ReportRange = {
  from: Date;
  to: Date;
  fromParam: string;
  toParam: string;
  days: number;
};

/**
 * Resolve a preset (daily / weekly / monthly / yearly) or an explicit
 * `from`/`to` pair into an inclusive business-date range. Swapped or
 * malformed dates are corrected here so a report never silently returns
 * an empty range because "From" was picked after "To".
 */
export function rangeForPreset(preset: string, fromParam: string, toParam: string): ReportRange {
  const today = dayKey(new Date());
  let from = isDayString(fromParam) ? fromParam : today;
  let to = isDayString(toParam) ? toParam : today;

  if (preset === "daily" || preset === "today" || preset === "hourly") {
    from = today;
    to = today;
  } else if (preset === "weekly") {
    from = dayKey(new Date(Date.parse(`${today}T00:00:00.000Z`) - 6 * DAY_MS));
    to = today;
  } else if (preset === "monthly") {
    from = `${today.slice(0, 7)}-01`;
    to = today;
  } else if (preset === "yearly") {
    from = `${today.slice(0, 4)}-01-01`;
    to = today;
  }

  if (from > to) [from, to] = [to, from];
  return {
    from: startOfDay(from),
    to: endOfDay(to),
    fromParam: from,
    toParam: to,
    days: rangeDays(from, to),
  };
}

/* ------------------------------------------------------------------ *
 * Order shape + helpers
 * ------------------------------------------------------------------ */

export type LoadedOrder = Prisma.OrderGetPayload<{
  include: {
    items: { include: { menuItem: { include: { category: { select: { name: true } } } } } };
    table: { select: { tableNumber: true } };
    payments: true;
  };
}>;

export function parseOptions(raw: string | null | undefined) {
  if (!raw) return { variant: null as string | null, addOns: [] as { name: string; price: number }[], combo: false };
  try {
    const parsed = JSON.parse(raw) as {
      variant?: string;
      addOns?: { name?: string; price?: number }[];
      combo?: boolean;
      deal?: boolean;
    };
    return {
      variant: parsed.variant ?? null,
      addOns: (parsed.addOns ?? [])
        .filter((a) => a?.name)
        .map((a) => ({ name: String(a.name), price: Number(a.price) || 0 })),
      combo: Boolean(parsed.combo || parsed.deal),
    };
  } catch {
    return { variant: null, addOns: [] as { name: string; price: number }[], combo: false };
  }
}

export function isRefunded(order: LoadedOrder) {
  return order.payments.some((p) => p.status === "REFUNDED");
}

export function orderTypeLabel(type: string) {
  if (type === "TAKE_AWAY") return "Takeaway";
  if (type === "DELIVERY") return "Delivery";
  if (type === "DINE_IN") return "Dine-in";
  return type.replace(/_/g, " ");
}

export function paymentMethodOf(order: LoadedOrder) {
  const paid = order.payments.find((p) => p.status === "PAID") ?? order.payments[0];
  return paid?.method ?? "UNRECORDED";
}

export function paymentMethodLabel(method: string) {
  if (method === "UNRECORDED") return "Not recorded";
  return method
    .replace(/_/g, " ")
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\bPay At Counter\b/i, "Pay at counter");
}

/**
 * Every order belongs to exactly one bucket, so status counts always add up
 * to `totalOrders` (the donut used to drop cancelled/refunded rows from the
 * slices while still counting them in the centre total).
 * A refund outranks the stored status: refunded money is never also sales.
 */
export type StatusBucket = "REFUNDED" | "CANCELLED" | "NEW" | "COMPLETED" | "REPORTED" | "OTHER";

export function statusBucket(order: LoadedOrder): StatusBucket {
  const current = normalizeOrderStatus(order.status);
  if (isRefunded(order) || current === "REFUNDED") return "REFUNDED";
  if (current === "CANCELLED") return "CANCELLED";
  if (current === "NEW") return "NEW";
  if (current === "COMPLETED") return "COMPLETED";
  if (current === "REPORTED") return "REPORTED";
  return "OTHER";
}

/** Sales that count toward revenue: saved out of the kitchen, not refunded. */
export function isEligibleSale(order: LoadedOrder) {
  const bucket = statusBucket(order);
  return bucket === "COMPLETED" || bucket === "REPORTED";
}

/** Server-side status filter — the screen list and the Excel export share it. */
export function matchesStatusFilter(order: LoadedOrder, status: string) {
  const bucket = statusBucket(order);
  if (status === "COMPLETED") return bucket === "COMPLETED" || bucket === "REPORTED";
  if (status === "NEW") return bucket === "NEW";
  if (status === "CANCELLED") return bucket === "CANCELLED";
  if (status === "REFUNDED") return bucket === "REFUNDED";
  return normalizeOrderStatus(order.status) === status;
}

/* ------------------------------------------------------------------ *
 * Pricing — one implementation shared with the printed bill
 * ------------------------------------------------------------------ */

export type OrderPricing = {
  /** Sum of the priced lines, before any order-level discount. */
  itemsSubtotal: number;
  /** Reward + manual discount stored on the order. */
  discount: number;
  /** What the discount applies to: items − discount. */
  taxable: number;
  /** Tax actually charged (10% embedded in guest-menu orders, 15% added here). */
  tax: number;
  /** What the customer pays — the figure on the printed receipt. */
  charged: number;
};

export type PricedOrderFields = {
  total: number;
  discountTotal?: number | null;
  rewardPoints?: number | null;
  rewardName?: string | null;
  items: { subtotal: number }[];
};

/**
 * `Order.total` means two different things in this database (guest-menu
 * orders store the tax-inclusive quote, dashboard orders store the pre-tax
 * amount), so reports recover the real breakdown with the exact function the
 * receipt printer uses. Reports and bills can therefore never disagree.
 */
export function priceOrder(order: PricedOrderFields): OrderPricing {
  const itemsSubtotal = order.items.reduce((sum, item) => sum + item.subtotal, 0);
  const billing = calcBillingTotals(itemsSubtotal, undefined, {
    total: order.total,
    discountTotal: order.discountTotal ?? 0,
    rewardPoints: order.rewardPoints ?? null,
    rewardName: order.rewardName ?? null,
  });
  return {
    itemsSubtotal,
    discount: billing.discountAmount,
    taxable: billing.taxableAmount,
    tax: billing.gstAmount,
    charged: billing.grandTotal,
  };
}

function money(n: number) {
  return Math.round(n * 100) / 100;
}

/* ------------------------------------------------------------------ *
 * Payload
 * ------------------------------------------------------------------ */

export type ReportPayload = {
  view: string;
  report: string;
  from: string;
  to: string;
  days: number;
  timezone: string;
  restaurant: string;
  filters: { orderType: string; paymentMethod: string; status: string; preset: string };
  availableFilters: { orderTypes: { value: string; label: string }[]; paymentMethods: string[] };
  capabilities: {
    delivery: boolean;
    cancelled: boolean;
    refunded: boolean;
    cashierAttribution: boolean;
    multiBranch: boolean;
    costsRecorded: boolean;
  };
  summary: {
    totalOrders: number;
    completedOrders: number;
    soldOrders: number;
    pendingOrders: number;
    cancelledOrders: number;
    refundedOrders: number;
    /** Items priced at menu price, before any discount. */
    grossSales: number;
    /** Reward + manual discounts taken off. */
    discountsGiven: number;
    discountRate: number;
    ordersWithDiscount: number;
    rewardPointsRedeemed: number;
    /** grossSales − discountsGiven (tax excluded). */
    netSales: number;
    taxCollected: number;
    /** netSales + taxCollected — what the till actually took. */
    totalCollected: number;
    averageOrderValue: number;
    cogs: number;
    grossProfit: number;
    netProfit: number;
    foodCostPct: number;
    expenseTotal: number;
    missingCostLines: number;
  };
  rewards: { name: string; orders: number; amount: number; points: number }[];
  daily: { date: string; orders: number; revenue: number; discounts: number; tax: number }[];
  hourly: { hour: number; orders: number; revenue: number }[];
  byType: { type: string; label: string; count: number; revenue: number }[];
  byBranch: { name: string; count: number; revenue: number; cogs: number; expenses: number; profit: number }[];
  byCashier: { name: string; role: string; note: string; count: number; revenue: number }[];
  byPayment: { method: string; label: string; count: number; revenue: number }[];
  ordersByStatus: { status: string; label: string; count: number; revenue: number }[];
  products: ReportProduct[];
  leastProducts: ReportProduct[];
  categories: { name: string; quantity: number; revenue: number; cost: number; missingCost: boolean }[];
  addons: { name: string; quantity: number; revenue: number }[];
  combos: ReportProduct[];
  expenses: { id: string; category: string; amount: number; note: string | null; incurredAt: string }[];
  recentOrders: SerializedOrder[];
  notes: string[];
};

export type ReportProduct = {
  name: string;
  category: string;
  quantity: number;
  revenue: number;
  cost: number;
  missingCost: boolean;
  combo: boolean;
};

export type SerializedOrder = {
  id: string;
  orderNumber: string;
  customerName: string;
  tableNumber: number | null;
  status: string;
  statusLabel: string;
  orderType: string;
  orderTypeLabel: string;
  /** Waiter assigned at print time, null for bills printed before staff assignment. */
  waiterName: string | null;
  paymentMethod: string;
  paymentMethodLabel: string;
  refunded: boolean;
  /** Items priced at menu price, before discount. */
  itemsTotal: number;
  discount: number;
  tax: number;
  /** What the customer paid (tax included). */
  total: number;
  createdAt: string;
  itemCount: number;
  items: { itemName: string; quantity: number; unitPrice: number; subtotal: number }[];
};

export type ReportInput = {
  view: string;
  report: string;
  range: ReportRange;
  preset: string;
  filters: { orderType: string; paymentMethod: string; status: string };
  restaurantName: string | null;
  orders: LoadedOrder[];
  staff: { id: string; name: string; role: string }[];
  expenses: { id: string; category: string; amount: number; note: string | null; incurredAt: Date }[];
};

const STATUS_BUCKETS: { key: StatusBucket; label: string }[] = [
  { key: "NEW", label: "New" },
  { key: "COMPLETED", label: "Reported (legacy)" },
  { key: "REPORTED", label: "Reported" },
  { key: "CANCELLED", label: "Cancelled" },
  { key: "REFUNDED", label: "Refunded" },
  { key: "OTHER", label: "Other" },
];

/** Turn loaded records into the report payload the dashboard renders and exports. */
export function buildReportPayload(input: ReportInput): ReportPayload {
  const { range, filters, orders, staff, expenses, restaurantName, view, report, preset } = input;

  // Available filter choices come from the unfiltered period so a filter can
  // always be removed again, even when it currently matches nothing.
  const typeOptions = [...new Set(orders.map((o) => o.orderType))].sort().map((value) => ({
    value,
    label: orderTypeLabel(value),
  }));

  const filtered = orders.filter((o) => {
    if (filters.orderType && o.orderType !== filters.orderType) return false;
    if (filters.paymentMethod && paymentMethodOf(o) !== filters.paymentMethod) return false;
    if (filters.status && !matchesStatusFilter(o, filters.status)) return false;
    return true;
  });

  // Method choices are derived with only the type filter applied, so picking
  // a method never removes the other methods from the dropdown (you can
  // always change or clear your choice).
  const methodOptions = [
    ...new Set(orders.filter((o) => !filters.orderType || o.orderType === filters.orderType).map(paymentMethodOf)),
  ].sort();

  const rows = filtered.map((o) => ({ order: o, price: priceOrder(o), bucket: statusBucket(o) }));
  const sales = rows.filter((r) => r.bucket === "COMPLETED" || r.bucket === "REPORTED");
  const refunded = rows.filter((r) => r.bucket === "REFUNDED");
  const cancelled = rows.filter((r) => r.bucket === "CANCELLED");
  const pending = rows.filter((r) => r.bucket === "NEW" || r.bucket === "OTHER");

  const grossSales = money(rows.reduce((s, r) => s + r.price.itemsSubtotal, 0));
  const discountsGiven = money(rows.reduce((s, r) => s + r.price.discount, 0));
  const netSales = money(grossSales - discountsGiven);
  const taxCollected = money(sales.reduce((s, r) => s + r.price.tax, 0));
  const totalCollected = money(sales.reduce((s, r) => s + r.price.charged, 0));

  // ---- Rewards / discounts -------------------------------------------------
  const rewardMap = new Map<string, { orders: number; amount: number; points: number }>();
  let ordersWithDiscount = 0;
  let rewardPointsRedeemed = 0;
  for (const r of rows) {
    if (r.price.discount > 0) ordersWithDiscount += 1;
    const points = r.order.rewardPoints ?? 0;
    rewardPointsRedeemed += points;
    const name = r.order.rewardName?.trim() || "Manual discount";
    const prev = rewardMap.get(name) ?? { orders: 0, amount: 0, points: 0 };
    if (r.price.discount > 0 || points > 0) {
      prev.orders += 1;
      prev.amount += r.price.discount;
      prev.points += points;
      rewardMap.set(name, prev);
    }
  }
  const rewards = [...rewardMap.entries()]
    .map(([name, v]) => ({ name, orders: v.orders, amount: money(v.amount), points: v.points }))
    .sort((a, b) => b.amount - a.amount);

  // ---- Time series ---------------------------------------------------------
  const dailyMap = new Map<string, { orders: number; revenue: number; discounts: number; tax: number }>();
  const hourlyMap = new Map<number, { orders: number; revenue: number }>();
  for (const r of sales) {
    const created = new Date(r.order.createdAt);
    const key = dayKey(created);
    const day = dailyMap.get(key) ?? { orders: 0, revenue: 0, discounts: 0, tax: 0 };
    day.orders += 1;
    day.revenue += r.price.charged;
    day.discounts += r.price.discount;
    day.tax += r.price.tax;
    dailyMap.set(key, day);

    const hour = businessHour(created);
    const slot = hourlyMap.get(hour) ?? { orders: 0, revenue: 0 };
    slot.orders += 1;
    slot.revenue += r.price.charged;
    hourlyMap.set(hour, slot);
  }

  const daily: ReportPayload["daily"] = [];
  const cursor = new Date(range.from.getTime());
  let guard = 0;
  while (cursor.getTime() <= range.to.getTime() && guard <= MAX_RANGE_DAYS) {
    const key = dayKey(cursor);
    const d = dailyMap.get(key) ?? { orders: 0, revenue: 0, discounts: 0, tax: 0 };
    daily.push({
      date: key,
      orders: d.orders,
      revenue: money(d.revenue),
      discounts: money(d.discounts),
      tax: money(d.tax),
    });
    cursor.setTime(cursor.getTime() + DAY_MS);
    guard += 1;
  }

  const hourly = Array.from({ length: 24 }, (_, hour) => {
    const h = hourlyMap.get(hour) ?? { orders: 0, revenue: 0 };
    return { hour, orders: h.orders, revenue: money(h.revenue) };
  });

  // ---- Order type / payment ------------------------------------------------
  const byType = ["DINE_IN", "TAKE_AWAY", "DELIVERY"].map((type) => {
    const list = sales.filter((r) => r.order.orderType === type);
    return {
      type,
      label: orderTypeLabel(type),
      count: list.length,
      revenue: money(list.reduce((s, r) => s + r.price.charged, 0)),
    };
  });

  const paymentMap = new Map<string, { count: number; revenue: number }>();
  for (const r of sales) {
    const method = paymentMethodOf(r.order);
    const row = paymentMap.get(method) ?? { count: 0, revenue: 0 };
    row.count += 1;
    row.revenue += r.price.charged;
    paymentMap.set(method, row);
  }
  const byPayment = [...paymentMap.entries()]
    .map(([method, v]) => ({ method, label: paymentMethodLabel(method), count: v.count, revenue: money(v.revenue) }))
    .sort((a, b) => b.revenue - a.revenue);

  // ---- Menu ----------------------------------------------------------------
  const itemMap = new Map<string, ReportProduct>();
  const categoryMap = new Map<string, { quantity: number; revenue: number; cost: number; missingCost: boolean }>();
  const addonMap = new Map<string, { quantity: number; revenue: number }>();
  let missingCostLines = 0;
  let cogs = 0;

  for (const r of sales) {
    for (const item of r.order.items) {
      const opts = parseOptions(item.selectedOptions);
      const catName = item.menuItem?.category?.name ?? "Uncategorized";
      const unitCost = item.menuItem?.costPrice;
      const lineCost = unitCost == null ? 0 : unitCost * item.quantity;
      const missing = unitCost == null;
      if (missing) missingCostLines += 1;
      cogs += lineCost;

      const prev =
        itemMap.get(item.itemName) ?? {
          name: item.itemName,
          category: catName,
          quantity: 0,
          revenue: 0,
          cost: 0,
          missingCost: false,
          combo: false,
        };
      prev.quantity += item.quantity;
      prev.revenue += item.subtotal;
      prev.cost += lineCost;
      prev.missingCost = prev.missingCost || missing;
      prev.combo = prev.combo || opts.combo;
      itemMap.set(item.itemName, prev);

      const cat = categoryMap.get(catName) ?? { quantity: 0, revenue: 0, cost: 0, missingCost: false };
      cat.quantity += item.quantity;
      cat.revenue += item.subtotal;
      cat.cost += lineCost;
      cat.missingCost = cat.missingCost || missing;
      categoryMap.set(catName, cat);

      for (const add of opts.addOns) {
        const a = addonMap.get(add.name) ?? { quantity: 0, revenue: 0 };
        a.quantity += item.quantity;
        a.revenue += add.price * item.quantity;
        addonMap.set(add.name, a);
      }
    }
  }

  const products: ReportProduct[] = [...itemMap.values()]
    .map((p) => ({ ...p, revenue: money(p.revenue), cost: money(p.cost) }))
    .sort((a, b) => b.quantity - a.quantity);
  const categories = [...categoryMap.entries()]
    .map(([name, v]) => ({ name, quantity: v.quantity, revenue: money(v.revenue), cost: money(v.cost), missingCost: v.missingCost }))
    .sort((a, b) => b.revenue - a.revenue);
  const addons = [...addonMap.entries()]
    .map(([name, v]) => ({ name, quantity: v.quantity, revenue: money(v.revenue) }))
    .sort((a, b) => b.revenue - a.revenue);
  const combos = products.filter((p) => p.combo);

  const expenseTotal = money(expenses.reduce((s, e) => s + e.amount, 0));
  const grossProfit = money(netSales - cogs);
  const netProfit = money(grossProfit - expenseTotal);
  const foodCostPct = netSales > 0 ? money((cogs / netSales) * 100) : 0;

  // ---- Status breakdown ----------------------------------------------------
  const ordersByStatus = STATUS_BUCKETS.map((bucket) => {
    const list = rows.filter((r) => r.bucket === bucket.key);
    return {
      status: bucket.key,
      label: bucket.label,
      count: list.length,
      revenue: money(list.reduce((sum, r) => sum + r.price.charged, 0)),
    };
  });

  const serializedOrders: SerializedOrder[] = rows
    .map((r) => ({
      id: r.order.id,
      orderNumber: r.order.orderNumber,
      customerName: customerDisplayName(r.order.customerName),
      tableNumber: isWalkinCustomer(r.order.customerName) ? null : r.order.table.tableNumber,
      status: r.order.status,
      statusLabel:
        r.bucket === "REFUNDED"
          ? "Refunded"
          : r.bucket === "CANCELLED"
            ? "Cancelled"
            : r.bucket === "OTHER"
              ? "Other"
              : statusLabel(r.order.status),
      orderType: r.order.orderType,
      orderTypeLabel: orderTypeLabel(r.order.orderType),
      waiterName: r.order.servedByName,
      paymentMethod: paymentMethodOf(r.order),
      paymentMethodLabel: paymentMethodLabel(paymentMethodOf(r.order)),
      refunded: r.bucket === "REFUNDED",
      itemsTotal: money(r.price.itemsSubtotal),
      discount: money(r.price.discount),
      tax: money(r.price.tax),
      total: money(r.price.charged),
      createdAt: r.order.createdAt.toISOString(),
      itemCount: r.order.items.reduce((sum, i) => sum + i.quantity, 0),
      items: r.order.items.map((i) => ({
        itemName: i.itemName,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        subtotal: i.subtotal,
      })),
    }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  // Waiter totals come from the name stored on the bill, so a renamed or deleted
  // waiter still owns the orders printed under that name.
  const cashierTotals = new Map<string, { count: number; revenue: number }>();
  for (const r of rows) {
    const name = r.order.servedByName?.trim();
    if (!name) continue;
    const current = cashierTotals.get(name) ?? { count: 0, revenue: 0 };
    current.count += 1;
    current.revenue += r.price.charged;
    cashierTotals.set(name, current);
  }
  const unassignedCashier = rows.filter((r) => !r.order.servedByName?.trim());

  const restaurant = restaurantName ?? "Lexcore Solutions";

  return {
    view,
    report,
    from: range.fromParam,
    to: range.toParam,
    days: range.days,
    timezone: BUSINESS_TZ_LABEL,
    restaurant,
    filters: { ...filters, preset },
    availableFilters: { orderTypes: typeOptions, paymentMethods: methodOptions },
    capabilities: {
      delivery: byType.some((t) => t.type === "DELIVERY" && t.count > 0),
      cancelled: cancelled.length > 0,
      refunded: refunded.length > 0,
      cashierAttribution: rows.some((r) => r.order.servedByName),
      multiBranch: false,
      costsRecorded: missingCostLines === 0 && products.length > 0,
    },
    summary: {
      totalOrders: rows.length,
      completedOrders: sales.length,
      soldOrders: sales.length,
      pendingOrders: pending.length,
      cancelledOrders: cancelled.length,
      refundedOrders: refunded.length,
      grossSales,
      discountsGiven,
      discountRate: grossSales > 0 ? money((discountsGiven / grossSales) * 100) : 0,
      ordersWithDiscount,
      rewardPointsRedeemed,
      netSales,
      taxCollected,
      totalCollected,
      averageOrderValue: sales.length ? money(totalCollected / sales.length) : 0,
      cogs: money(cogs),
      grossProfit,
      netProfit,
      foodCostPct,
      expenseTotal,
      missingCostLines,
    },
    rewards,
    daily,
    hourly,
    byType,
    byBranch: [
      {
        name: restaurant,
        count: sales.length,
        revenue: totalCollected,
        cogs: money(cogs),
        expenses: expenseTotal,
        profit: netProfit,
      },
    ],
    byCashier: [
      ...staff.map((u) => {
        const served = cashierTotals.get(u.name.trim()) ?? { count: 0, revenue: 0 };
        return {
          name: u.name,
          role: u.role,
          note:
            served.count > 0
              ? ""
              : "No orders assigned to this waiter in the selected period.",
          count: served.count,
          revenue: money(served.revenue),
        };
      }),
      // Names on older bills that no longer match a saved waiter (renamed or removed).
      ...[...cashierTotals.entries()]
        .filter(([name]) => !staff.some((u) => u.name.trim() === name))
        .map(([name, v]) => ({
          name,
          role: "-",
          note: "Printed under this name, which is no longer in the waiter list.",
          count: v.count,
          revenue: money(v.revenue),
        })),
      // Bills printed before waiter assignment stay countable.
      ...(unassignedCashier.length === 0
        ? []
        : [
            {
              name: "Unassigned",
              role: "-",
              note: "Printed without a waiter assignment.",
              count: unassignedCashier.length,
              revenue: money(unassignedCashier.reduce((sum, r) => sum + r.price.charged, 0)),
            },
          ]),
    ],
    byPayment,
    ordersByStatus,
    products,
    leastProducts: [...products].sort((a, b) => a.quantity - b.quantity),
    categories,
    addons,
    combos,
    expenses: expenses.map((e) => ({
      id: e.id,
      category: e.category,
      amount: e.amount,
      note: e.note,
      incurredAt: e.incurredAt.toISOString(),
    })),
    recentOrders: serializedOrders,
    notes: [
      `All dates and hours are ${BUSINESS_TZ_LABEL} business days.`,
      "Gross Sales = menu price × quantity before discounts; Net Sales = Gross − discounts (tax excluded); Total Collected = Net Sales + tax — the amount on the printed bill.",
      "Tax is read from each stored order (10% baked into guest-menu orders, 15% added by our bills), so it always matches the receipt and is never Rs. 0.",
      "COGS uses each product's recorded cost price × quantity sold. Missing costs are flagged, not invented.",
      "Refunded payments are excluded from sales and reported separately; cancelled orders never count as revenue.",
    ],
  };
}
