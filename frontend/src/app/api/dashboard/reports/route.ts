import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";
import { reportsUnlockedFor } from "@/lib/reportsPin";
import {
  dayKey,
  isEligibleSale,
  isRefunded,
  orderTypeLabel,
  parseOptions,
  paymentMethodOf,
  rangeForPreset,
  type LoadedOrder,
} from "@/lib/reportEngine";
import { isReportedOrder, normalizeOrderStatus, ORDER_STATUSES, STATUS_LABELS } from "@/lib/utils";

function money(n: number) {
  return Math.round(n * 100) / 100;
}

export const dynamic = "force-dynamic";

const VIEWS = ["home", "sales", "orders", "menu", "pnl"] as const;
const REPORTS = [
  "overview", "hourly", "type", "payment", "branch", "cashier", "grossnet",
  "daily", "weekly", "monthly", "yearly",
  "all", "completed", "pending", "cancelled", "refunded", "dinein", "takeaway", "delivery",
  "aov", "bydate", "best", "least", "product", "category", "qty", "revenue",
  "addons", "combos", "cogs", "expenses", "discount",
] as const;

function invalid(res: string[]) {
  return NextResponse.json(
    { error: `Unsupported report request: ${res.join(", ")}. Reload the page and try again.` },
    { status: 400 }
  );
}

type ReportData = {
  restaurant: { id: string; name: string } | null;
  orders: LoadedOrder[];
  staff: { id: string; name: string; role: string }[];
  expenses: { id: string; category: string; amount: number; note: string | null; incurredAt: Date }[];
};

/** All database reads for the report, kept out of the request path so failures are reportable. */
async function loadReportData(
  restaurantId: string,
  range: { from: Date; to: Date }
): Promise<ReportData> {
  const [restaurant, orders, staff, expenses] = await Promise.all([
    prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, name: true },
    }),
    prisma.order.findMany({
      where: {
        restaurantId,
        createdAt: { gte: range.from, lte: range.to },
      },
      include: {
        items: { include: { menuItem: { include: { category: { select: { name: true } } } } } },
        table: { select: { tableNumber: true } },
        payments: true,
      },
      orderBy: { createdAt: "desc" },
    }) as Promise<LoadedOrder[]>,
    prisma.user.findMany({
      where: { restaurantId },
      select: { id: true, name: true, role: true },
    }),
    prisma.expense.findMany({
      where: {
        restaurantId,
        incurredAt: { gte: range.from, lte: range.to },
      },
      orderBy: { incurredAt: "desc" },
    }),
  ]);

  return { restaurant, orders, staff, expenses };
}

export async function GET(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Your session has expired. Sign in again." }, { status: 401 });
  }
  if (!(await reportsUnlockedFor(session.user.restaurantId))) {
    return NextResponse.json({ error: "Reports PIN required" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const view = searchParams.get("view") ?? "home";
  const report = searchParams.get("report") ?? "";
  const bad: string[] = [];
  if (!(VIEWS as readonly string[]).includes(view)) bad.push(`view=${view}`);
  if (report && !(REPORTS as readonly string[]).includes(report)) bad.push(`report=${report}`);
  if (bad.length) return invalid(bad);

  const fromParam = searchParams.get("from") ?? dayKey(new Date());
  const toParam = searchParams.get("to") ?? dayKey(new Date());
  const orderType = searchParams.get("orderType") ?? "";
  const paymentMethod = searchParams.get("paymentMethod") ?? "";
  const status = searchParams.get("status") ?? "";
  const preset = searchParams.get("preset") ?? "";

  const range = rangeForPreset(preset || report, fromParam, toParam);
  if (Number.isNaN(range.from.getTime()) || Number.isNaN(range.to.getTime())) {
    return NextResponse.json(
      { error: "The date range is not valid. Pick dates in YYYY-MM-DD format." },
      { status: 400 }
    );
  }

  let data: ReportData;
  try {
    data = await loadReportData(session.user.restaurantId, range);
  } catch (e) {
    console.error("reports: database query failed", e);
    return NextResponse.json(
      { error: "The server could not read report data from the database. Please try again in a moment." },
      { status: 503 }
    );
  }
  const { restaurant, orders, staff, expenses } = data;

  const filtered = orders.filter((o) => {
    if (orderType && o.orderType !== orderType) return false;
    if (paymentMethod && paymentMethodOf(o) !== paymentMethod) return false;
    if (status && o.status !== status) return false;
    return true;
  });

  const salesOrders = filtered.filter(isEligibleSale);
  const grossSales = money(salesOrders.reduce((s, o) => s + o.total, 0));
  const taxEstimate = money(salesOrders.reduce((s, o) => s + o.total * (0.15 / 1.15), 0));
  const netSales = money(grossSales);
  const refunded = filtered.filter(isRefunded);
  const cancelled = filtered.filter((o) => o.status === "CANCELLED");

  const dailyMap = new Map<string, { orders: number; revenue: number }>();
  const hourlyMap = new Map<number, { orders: number; revenue: number }>();
  for (const o of salesOrders) {
    const dk = dayKey(new Date(o.createdAt));
    const d = dailyMap.get(dk) ?? { orders: 0, revenue: 0 };
    d.orders += 1;
    d.revenue += o.total;
    dailyMap.set(dk, d);
    const hour = new Date(o.createdAt).getHours();
    const h = hourlyMap.get(hour) ?? { orders: 0, revenue: 0 };
    h.orders += 1;
    h.revenue += o.total;
    hourlyMap.set(hour, h);
  }

  const daily: { date: string; orders: number; revenue: number }[] = [];
  const cursor = new Date(range.from.getTime());
  while (cursor.getTime() <= range.to.getTime()) {
    const key = dayKey(cursor);
    daily.push({ date: key, ...(dailyMap.get(key) ?? { orders: 0, revenue: 0 }) });
    cursor.setDate(cursor.getDate() + 1);
  }

  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    ...(hourlyMap.get(hour) ?? { orders: 0, revenue: 0 }),
  }));

  const byType = ["DINE_IN", "TAKE_AWAY", "DELIVERY"].map((type) => {
    const list = salesOrders.filter((o) => o.orderType === type);
    return {
      type,
      label: orderTypeLabel(type),
      count: list.length,
      revenue: money(list.reduce((s, o) => s + o.total, 0)),
    };
  });

  const byPayment = new Map<string, { count: number; revenue: number }>();
  for (const o of salesOrders) {
    const method = paymentMethodOf(o);
    const row = byPayment.get(method) ?? { count: 0, revenue: 0 };
    row.count += 1;
    row.revenue += o.total;
    byPayment.set(method, row);
  }

  const itemMap = new Map<
    string,
    { name: string; category: string; quantity: number; revenue: number; cost: number; missingCost: boolean; combo: boolean }
  >();
  const categoryMap = new Map<string, { quantity: number; revenue: number; cost: number; missingCost: boolean }>();
  const addonMap = new Map<string, { quantity: number; revenue: number }>();
  let missingCostLines = 0;
  let cogs = 0;

  for (const o of salesOrders) {
    for (const item of o.items) {
      const opts = parseOptions(item.selectedOptions);
      const catName = item.menuItem?.category?.name ?? "Uncategorized";
      const unitCost = item.menuItem?.costPrice;
      const lineCost = unitCost == null ? 0 : unitCost * item.quantity;
      const missing = unitCost == null;
      if (missing) missingCostLines += 1;
      cogs += lineCost;

      const key = item.itemName;
      const prev = itemMap.get(key) ?? {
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
      itemMap.set(key, prev);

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

  const products = [...itemMap.values()].sort((a, b) => b.quantity - a.quantity);
  const categories = [...categoryMap.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.revenue - a.revenue);
  const addons = [...addonMap.entries()]
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.revenue - a.revenue);
  const combos = products.filter((p) => p.combo);

  const expenseTotal = money(expenses.reduce((s, e) => s + e.amount, 0));
  const grossProfit = money(netSales - cogs);
  const netProfit = money(grossProfit - expenseTotal);
  const foodCostPct = netSales > 0 ? money((cogs / netSales) * 100) : 0;

  const statusRows = ORDER_STATUSES.map((s) => {
    const list = filtered.filter((o) => normalizeOrderStatus(o.status) === s);
    return {
      status: s,
      label: STATUS_LABELS[s],
      count: list.length,
      revenue: money(list.reduce((sum, o) => sum + o.total, 0)),
    };
  });

  const serializedOrders = filtered.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    customerName: o.customerName,
    tableNumber: o.customerName === "Walking Customer" ? null : o.table.tableNumber,
    status: o.status,
    orderType: o.orderType,
    paymentMethod: paymentMethodOf(o),
    total: o.total,
    createdAt: o.createdAt,
    itemCount: o.items.reduce((sum, i) => sum + i.quantity, 0),
    items: o.items.map((i) => ({
      itemName: i.itemName,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      subtotal: i.subtotal,
    })),
  }));

  return NextResponse.json({
    view,
    report,
    from: range.fromParam,
    to: range.toParam,
    restaurant: restaurant?.name ?? "4am Coffee",
    capabilities: {
      delivery: filtered.some((o) => o.orderType === "DELIVERY"),
      cancelled: cancelled.length > 0,
      cashierAttribution: false,
      multiBranch: false,
      costsRecorded: missingCostLines === 0 && products.length > 0,
    },
    summary: {
      totalOrders: filtered.length,
      completedOrders: filtered.filter((o) => isReportedOrder(o.status)).length,
      pendingOrders: filtered.filter((o) => !isReportedOrder(o.status) && o.status !== "CANCELLED").length,
      cancelledOrders: cancelled.length,
      refundedOrders: refunded.length,
      grossSales,
      netSales,
      taxEstimate,
      averageOrderValue: salesOrders.length ? money(netSales / salesOrders.length) : 0,
      cogs: money(cogs),
      grossProfit,
      netProfit,
      foodCostPct,
      expenseTotal,
      missingCostLines,
      discountImpact: 0,
      discountNote:
        "Discounts are applied at print time and are not stored on orders, so discount impact cannot be calculated from saved records.",
    },
    daily,
    hourly,
    byType,
    byBranch: [
      {
        name: restaurant?.name ?? "4am Coffee",
        count: salesOrders.length,
        revenue: netSales,
        cogs: money(cogs),
        expenses: expenseTotal,
        profit: netProfit,
      },
    ],
    byCashier: staff.map((u) => ({
      name: u.name,
      role: u.role,
      note: "Orders are not attributed to a cashier in the current data model.",
      count: 0,
      revenue: 0,
    })),
    byPayment: [...byPayment.entries()].map(([method, v]) => ({ method, ...v })),
    ordersByStatus: statusRows,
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
      incurredAt: e.incurredAt,
    })),
    recentOrders: serializedOrders,
    notes: [
      "Gross/net sales use completed and reported orders, excluding refunded payments.",
      "Cancelled and delivery order types appear only when those records exist.",
      "COGS uses each product's recorded cost price × quantity sold. Missing costs are flagged, not invented.",
      "GST is estimated from totals using the 15% receipt rate when a separate tax field is not stored.",
    ],
  });
}
