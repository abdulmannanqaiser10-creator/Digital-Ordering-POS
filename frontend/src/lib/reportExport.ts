import type { ExportSheet, ExportRow, ExportColumn, CellFormat } from "@/lib/exportReport";
import type { ReportPayload } from "@/lib/reportEngine";
import { BUSINESS_TZ_OFFSET_MINUTES } from "@/lib/reportEngine";

/**
 * Turns the report payload into the multi-sheet workbook the Export Excel
 * button writes. Built as a pure function so every sheet can be asserted
 * against real data without a browser.
 */

const TZ_MS = BUSINESS_TZ_OFFSET_MINUTES * 60_000;

export type ReportExport = {
  /** Cells the summary sheet formats individually (money / count / percent). */
  sheets: ExportSheet[];
  meta: { label: string; value: string }[];
  notes: string[];
  /** One-line description of the active filters, used in the file name and PDF. */
  filterLabel: string;
};

type Options = {
  view: string;
  sub: string;
  /** Human label of the active sub-report (from the tab list). */
  subLabel: string;
  data: ReportPayload;
};

const col = (key: string, label: string): ExportColumn => ({ key, label });

function atNoon(iso: string): Date {
  const d = new Date(iso);
  const shifted = new Date(d.getTime() + TZ_MS);
  return new Date(
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 12, 0, 0, 0)
  );
}

function dayOf(iso: string): Date {
  return atNoon(iso);
}

function businessTime(iso: string): string {
  const shifted = new Date(new Date(iso).getTime() + TZ_MS);
  return `${String(shifted.getUTCHours()).padStart(2, "0")}:${String(shifted.getUTCMinutes()).padStart(2, "0")}`;
}

function describeFilters(data: ReportPayload): string {
  const parts: string[] = [];
  if (data.filters.orderType) parts.push(`Type: ${data.filters.orderType.replace(/_/g, " ").toLowerCase()}`);
  if (data.filters.paymentMethod) parts.push(`Payment: ${data.filters.paymentMethod.replace(/_/g, " ")}`);
  if (data.filters.status) parts.push(`Status: ${data.filters.status.toLowerCase()}`);
  return parts.length ? parts.join(" · ") : "All order types, payments and statuses";
}

/** Summary sheet — every figure needed to read the period at a glance. */
function summarySheet(data: ReportPayload, context: string): ExportSheet {
  const s = data.summary;
  const rows: ExportRow[] = [];
  const formatsByRow: Record<number, Record<string, CellFormat>> = {};
  const push = (metric: string, value: string | number, detail: string, format?: CellFormat) => {
    const index = rows.length;
    rows.push({ metric, value, detail });
    if (format) formatsByRow[index] = { value: format };
  };

  push("Branch", data.restaurant, "");
  push("Report", context, "");
  push("Period", `${data.from} → ${data.to}`, `${data.days} business day${data.days === 1 ? "" : "s"}`);
  push("Timezone", data.timezone, "Report days and hours follow the café's business calendar");
  push("Filters", describeFilters(data), "");

  push("Total orders", s.totalOrders, "All records in the selected period", "int");
  push("Sold orders", s.soldOrders, "Completed and reported, excluding refunds", "int");
  push("Pending orders", s.pendingOrders, "", "int");
  push("Cancelled orders", s.cancelledOrders, "", "int");
  push("Refunded orders", s.refundedOrders, "", "int");

  push("Gross sales", s.grossSales, "Menu price × quantity, before discounts", "money");
  push("Discounts given", -Math.abs(s.discountsGiven), `${s.ordersWithDiscount} order(s) discounted · ${s.rewardPointsRedeemed} reward points redeemed`, "money");
  push("Net sales", s.netSales, "Gross sales − discounts (tax excluded)", "money");
  push("Tax collected", s.taxCollected, "Charged tax on sold orders", "money");
  push("Total collected", s.totalCollected, "Net sales + tax — what the till took", "money");
  push("Average order value", s.averageOrderValue, "Total collected ÷ sold orders", "money");

  push("Discount rate", s.discountRate, "Discounts ÷ gross sales", "percent");
  push("COGS", s.cogs, s.missingCostLines > 0 ? `${s.missingCostLines} sold line(s) have no recorded cost` : "Recorded product costs", "money");
  push("Gross profit", s.grossProfit, "Net sales − COGS", "money");
  push("Expenses", s.expenseTotal, `${data.expenses.length} expense record(s) in period`, "money");
  push("Net profit", s.netProfit, "Gross profit − expenses", "money");
  push("Food cost %", s.foodCostPct, "COGS ÷ net sales", "percent");

  for (const t of data.byType) {
    if (t.count > 0) push(`${t.label} orders`, t.count, "", "int");
  }
  for (const p of data.byPayment) {
    if (p.count > 0) push(`Paid — ${p.label}`, p.revenue, `${p.count} order(s)`, "money");
  }
  for (const r of data.rewards) {
    push(`Reward — ${r.name}`, r.amount, `${r.orders} order(s) · ${r.points} points`, "money");
  }

  return {
    name: "Summary",
    columns: [col("metric", "Metric"), col("value", "Value"), col("detail", "Notes")],
    rows,
    formatsByRow,
  };
}

function ordersSheet(data: ReportPayload, name: string, orders: ReportPayload["recentOrders"], label: string): ExportSheet {
  const columns: ExportColumn[] = [
    col("order", "Order #"),
    col("date", "Date"),
    col("time", "Time"),
    col("customer", "Customer"),
    col("waiter", "Waiter"),
    col("table", "Table"),
    col("type", "Order type"),
    col("status", "Status"),
    col("payment", "Payment"),
    col("qty", "Items"),
    col("itemsTotal", "Items total"),
    col("discount", "Discount"),
    col("tax", "Tax"),
    col("total", "Total paid"),
    col("detail", "Items detail"),
  ];

  const rows: ExportRow[] = orders.map((o) => ({
    order: `#${o.orderNumber}`,
    date: dayOf(o.createdAt),
    time: businessTime(o.createdAt),
    customer: o.customerName,
    waiter: o.waiterName ?? "—",
    table: o.tableNumber == null ? "—" : `T${String(o.tableNumber).padStart(2, "0")}`,
    type: o.orderTypeLabel,
    status: o.statusLabel,
    payment: o.paymentMethodLabel,
    qty: o.itemCount,
    itemsTotal: o.itemsTotal,
    discount: o.discount,
    tax: o.tax,
    total: o.total,
    detail: o.items.map((i) => `${i.quantity} × ${i.itemName}`).join("; "),
  }));

  return {
    name,
    columns,
    rows,
    formats: {
      date: "date",
      qty: "int",
      itemsTotal: "money",
      discount: "money",
      tax: "money",
      total: "money",
    },
    totals: {
      label: `${label} (${orders.length})`,
      values: {
        qty: orders.reduce((t, o) => t + o.itemCount, 0),
        itemsTotal: orders.reduce((t, o) => t + o.itemsTotal, 0),
        discount: orders.reduce((t, o) => t + o.discount, 0),
        tax: orders.reduce((t, o) => t + o.tax, 0),
        total: orders.reduce((t, o) => t + o.total, 0),
      },
    },
  };
}

function dailySheet(data: ReportPayload): ExportSheet {
  return {
    name: "Daily Sales",
    columns: [
      col("date", "Date"),
      col("orders", "Orders"),
      col("discounts", "Discounts"),
      col("tax", "Tax"),
      col("revenue", "Total collected"),
    ],
    rows: data.daily.map((d) => ({
      date: new Date(`${d.date}T12:00:00Z`),
      orders: d.orders,
      discounts: d.discounts,
      tax: d.tax,
      revenue: d.revenue,
    })),
    formats: { date: "date", orders: "int", discounts: "money", tax: "money", revenue: "money" },
    totals: {
      label: `TOTAL (${data.daily.length} day${data.daily.length === 1 ? "" : "s"})`,
      values: {
        orders: data.daily.reduce((t, d) => t + d.orders, 0),
        discounts: data.daily.reduce((t, d) => t + d.discounts, 0),
        tax: data.daily.reduce((t, d) => t + d.tax, 0),
        revenue: data.daily.reduce((t, d) => t + d.revenue, 0),
      },
    },
  };
}

function menuSheet(data: ReportPayload, name: string): ExportSheet {
  const rows: ExportRow[] = data.products.map((p) => ({
    item: p.name,
    category: p.category,
    qty: p.quantity,
    revenue: p.revenue,
    cost: p.missingCost ? null : p.cost,
    profit: p.missingCost ? null : Math.round((p.revenue - p.cost) * 100) / 100,
    costRecorded: p.missingCost ? "No" : "Yes",
  }));
  const anyMissing = data.products.some((p) => p.missingCost);
  return {
    name,
    columns: [
      col("item", "Item"),
      col("category", "Category"),
      col("qty", "Qty sold"),
      col("revenue", "Revenue"),
      col("cost", "Cost"),
      col("profit", "Profit"),
      col("costRecorded", "Cost recorded"),
    ],
    rows,
    formats: { qty: "int", revenue: "money", cost: "money", profit: "money" },
    totals: {
      label: `TOTAL (${rows.length} item${rows.length === 1 ? "" : "s"})`,
      values: {
        qty: data.products.reduce((t, p) => t + p.quantity, 0),
        revenue: data.products.reduce((t, p) => t + p.revenue, 0),
        ...(anyMissing
          ? {}
          : {
              cost: data.products.reduce((t, p) => t + p.cost, 0),
              profit: data.products.reduce((t, p) => t + (p.revenue - p.cost), 0),
            }),
      },
    },
  };
}

function categorySheet(data: ReportPayload): ExportSheet {
  const anyMissing = data.categories.some((c) => c.missingCost);
  return {
    name: "Categories",
    columns: [
      col("category", "Category"),
      col("qty", "Qty sold"),
      col("revenue", "Revenue"),
      col("cost", "Cost"),
      col("profit", "Profit"),
      col("costRecorded", "Cost recorded"),
    ],
    rows: data.categories.map((c) => ({
      category: c.name,
      qty: c.quantity,
      revenue: c.revenue,
      cost: c.missingCost ? null : c.cost,
      profit: c.missingCost ? null : Math.round((c.revenue - c.cost) * 100) / 100,
      costRecorded: c.missingCost ? "No" : "Yes",
    })),
    formats: { qty: "int", revenue: "money", cost: "money", profit: "money" },
    totals: {
      label: `TOTAL (${data.categories.length} categor${data.categories.length === 1 ? "y" : "ies"})`,
      values: {
        qty: data.categories.reduce((t, c) => t + c.quantity, 0),
        revenue: data.categories.reduce((t, c) => t + c.revenue, 0),
        ...(anyMissing
          ? {}
          : {
              cost: data.categories.reduce((t, c) => t + c.cost, 0),
              profit: data.categories.reduce((t, c) => t + (c.revenue - c.cost), 0),
            }),
      },
    },
  };
}

function rewardsSheet(data: ReportPayload): ExportSheet {
  return {
    name: "Rewards & Discounts",
    columns: [
      col("reward", "Reward / discount"),
      col("orders", "Orders"),
      col("amount", "Discount given"),
      col("points", "Points redeemed"),
    ],
    rows: data.rewards.map((r) => ({ reward: r.name, orders: r.orders, amount: r.amount, points: r.points })),
    formats: { orders: "int", amount: "money", points: "int" },
    totals: {
      label: `TOTAL (${data.rewards.length})`,
      values: {
        orders: data.rewards.reduce((t, r) => t + r.orders, 0),
        amount: data.rewards.reduce((t, r) => t + r.amount, 0),
        points: data.rewards.reduce((t, r) => t + r.points, 0),
      },
    },
  };
}

function expensesSheet(data: ReportPayload): ExportSheet {
  return {
    name: "Expenses",
    columns: [col("date", "Date"), col("category", "Category"), col("note", "Note"), col("amount", "Amount")],
    rows: data.expenses.map((e) => ({
      date: dayOf(e.incurredAt),
      category: e.category,
      note: e.note ?? "",
      amount: e.amount,
    })),
    formats: { date: "date", amount: "money" },
    totals: {
      label: `TOTAL (${data.expenses.length})`,
      values: { amount: data.expenses.reduce((t, e) => t + e.amount, 0) },
    },
  };
}

/** Active sub-report sheet: the exact table on screen, with a TOTAL row. */
function activeSheet(view: string, sub: string, label: string, data: ReportPayload): ExportSheet | null {
  const s = data.summary;

  // The home dashboard is a summary of summaries — its workbook is the
  // Summary sheet plus the standard daily/orders/menu sheets.
  if (view === "home") return null;

  if (view === "sales") {
    if (sub === "hourly")
      return {
        name: label,
        columns: [col("hour", "Hour"), col("orders", "Orders"), col("revenue", "Revenue")],
        rows: data.hourly.map((h) => ({ hour: `${String(h.hour).padStart(2, "0")}:00`, orders: h.orders, revenue: h.revenue })),
        formats: { orders: "int", revenue: "money" },
        totals: {
          label: "TOTAL (24 h)",
          values: { orders: data.hourly.reduce((t, h) => t + h.orders, 0), revenue: data.hourly.reduce((t, h) => t + h.revenue, 0) },
        },
      };
    if (sub === "type")
      return {
        name: label,
        columns: [col("type", "Order type"), col("count", "Orders"), col("revenue", "Revenue")],
        rows: data.byType.map((t) => ({ type: t.label, count: t.count, revenue: t.revenue })),
        formats: { count: "int", revenue: "money" },
        totals: {
          label: "TOTAL",
          values: { count: data.byType.reduce((t, x) => t + x.count, 0), revenue: data.byType.reduce((t, x) => t + x.revenue, 0) },
        },
      };
    if (sub === "payment")
      return {
        name: label,
        columns: [col("method", "Payment method"), col("count", "Orders"), col("revenue", "Revenue")],
        rows: data.byPayment.map((p) => ({ method: p.label, count: p.count, revenue: p.revenue })),
        formats: { count: "int", revenue: "money" },
        totals: {
          label: "TOTAL",
          values: { count: data.byPayment.reduce((t, x) => t + x.count, 0), revenue: data.byPayment.reduce((t, x) => t + x.revenue, 0) },
        },
      };
    if (sub === "cashier")
      return {
        name: label,
        columns: [col("name", "Staff"), col("role", "Role"), col("count", "Orders"), col("revenue", "Revenue")],
        rows: data.byCashier.map((c) => ({ name: c.name, role: c.role, count: c.count, revenue: c.revenue })),
        formats: { count: "int", revenue: "money" },
      };
    if (sub === "branch")
      return {
        name: label,
        columns: [col("name", "Branch"), col("count", "Orders"), col("revenue", "Revenue")],
        rows: data.byBranch.map((b) => ({ name: b.name, count: b.count, revenue: b.revenue })),
        formats: { count: "int", revenue: "money" },
        totals: {
          label: "TOTAL",
          values: { count: data.byBranch.reduce((t, b) => t + b.count, 0), revenue: data.byBranch.reduce((t, b) => t + b.revenue, 0) },
        },
      };
    if (sub === "grossnet")
      return {
        name: label,
        columns: [col("metric", "Metric"), col("value", "Amount")],
        rows: [
          { metric: "Gross sales (before discount)", value: s.grossSales },
          { metric: "Discounts given", value: -Math.abs(s.discountsGiven) },
          { metric: "Net sales (before tax)", value: s.netSales },
          { metric: "Tax collected", value: s.taxCollected },
          { metric: "Total collected (incl. tax)", value: s.totalCollected },
        ],
        formats: { value: "money" },
      };
    return dailySheet(data);
  }

  if (view === "orders") {
    if (sub === "bydate")
      return {
        name: label,
        columns: [col("date", "Date"), col("orders", "Order count")],
        rows: data.daily.map((d) => ({ date: new Date(`${d.date}T12:00:00Z`), orders: d.orders })),
        formats: { date: "date", orders: "int" },
        totals: { label: `TOTAL (${data.daily.length} days)`, values: { orders: data.daily.reduce((t, d) => t + d.orders, 0) } },
      };
    if (sub === "aov")
      return {
        name: label,
        columns: [col("metric", "Metric"), col("value", "Value")],
        rows: [
          { metric: "Total orders", value: s.totalOrders },
          { metric: "Sold orders", value: s.soldOrders },
          { metric: "Average order value (incl. tax)", value: s.averageOrderValue },
          { metric: "Total collected", value: s.totalCollected },
        ],
        formatsByRow: { 0: { value: "int" }, 1: { value: "int" }, 2: { value: "money" }, 3: { value: "money" } },
      };
    const list = filterOrdersForSub(data, sub);
    return ordersSheet(data, label, list, label);
  }

  if (view === "menu") {
    if (sub === "category") return categorySheet(data);
    if (sub === "addons")
      return {
        name: label,
        columns: [col("name", "Add-on"), col("quantity", "Qty"), col("revenue", "Revenue")],
        rows: data.addons.map((a) => ({ name: a.name, quantity: a.quantity, revenue: a.revenue })),
        formats: { quantity: "int", revenue: "money" },
        totals: {
          label: `TOTAL (${data.addons.length})`,
          values: {
            quantity: data.addons.reduce((t, a) => t + a.quantity, 0),
            revenue: data.addons.reduce((t, a) => t + a.revenue, 0),
          },
        },
      };
    if (sub === "combos")
      return {
        name: label,
        columns: [col("name", "Combo"), col("category", "Category"), col("quantity", "Qty"), col("revenue", "Revenue")],
        rows: data.combos.map((p) => ({ name: p.name, category: p.category, quantity: p.quantity, revenue: p.revenue })),
        formats: { quantity: "int", revenue: "money" },
        totals: {
          label: `TOTAL (${data.combos.length})`,
          values: {
            quantity: data.combos.reduce((t, p) => t + p.quantity, 0),
            revenue: data.combos.reduce((t, p) => t + p.revenue, 0),
          },
        },
      };
    return menuSheet(data, label);
  }

  // pnl
  if (sub === "expenses") return expensesSheet(data);
  if (sub === "cogs")
    return {
      name: label,
      columns: [col("metric", "Metric"), col("value", "Value")],
      rows: [
        { metric: "COGS", value: s.cogs },
        { metric: "Net sales", value: s.netSales },
        { metric: "Gross profit", value: s.grossProfit },
        { metric: "Food cost %", value: s.foodCostPct },
        { metric: "Sold lines missing a cost", value: s.missingCostLines },
      ],
      formatsByRow: {
        0: { value: "money" },
        1: { value: "money" },
        2: { value: "money" },
        3: { value: "percent" },
        4: { value: "int" },
      },
    };
  if (sub === "product") return menuSheet(data, label);
  if (sub === "category") return categorySheet(data);
  if (sub === "branch")
    return {
      name: label,
      columns: [col("name", "Branch"), col("revenue", "Revenue"), col("cogs", "COGS"), col("expenses", "Expenses"), col("profit", "Net profit")],
      rows: data.byBranch.map((b) => ({ name: b.name, revenue: b.revenue, cogs: b.cogs, expenses: b.expenses, profit: b.profit })),
      formats: { revenue: "money", cogs: "money", expenses: "money", profit: "money" },
      totals: {
        label: "TOTAL",
        values: {
          revenue: data.byBranch.reduce((t, b) => t + b.revenue, 0),
          cogs: data.byBranch.reduce((t, b) => t + b.cogs, 0),
          expenses: data.byBranch.reduce((t, b) => t + b.expenses, 0),
          profit: data.byBranch.reduce((t, b) => t + b.profit, 0),
        },
      },
    };
  if (sub === "discount")
    return {
      name: label,
      columns: [col("reward", "Reward / discount"), col("orders", "Orders"), col("amount", "Discount given"), col("points", "Points")],
      rows: data.rewards.map((r) => ({ reward: r.name, orders: r.orders, amount: r.amount, points: r.points })),
      formats: { orders: "int", amount: "money", points: "int" },
      totals: {
        label: "TOTAL",
        values: {
          orders: data.rewards.reduce((t, r) => t + r.orders, 0),
          amount: data.rewards.reduce((t, r) => t + r.amount, 0),
          points: data.rewards.reduce((t, r) => t + r.points, 0),
        },
      },
    };
  return {
    name: label,
    columns: [col("metric", "Metric"), col("value", "Amount")],
    rows: [
      { metric: "Net sales", value: s.netSales },
      { metric: "COGS", value: s.cogs },
      { metric: "Gross profit", value: s.grossProfit },
      { metric: "Expenses", value: s.expenseTotal },
      { metric: "Net profit", value: s.netProfit },
    ],
    formats: { value: "money" },
  };
}

/** Same predicate the API applied, so the export matches the on-screen list. */
export function filterOrdersForSub(data: ReportPayload, sub: string): ReportPayload["recentOrders"] {
  const list = data.recentOrders;
  if (sub === "completed") return list.filter((o) => !o.refunded && (o.status === "COMPLETED" || o.status === "REPORTED"));
  if (sub === "pending") return list.filter((o) => !o.refunded && o.status !== "COMPLETED" && o.status !== "REPORTED" && o.status !== "CANCELLED" && o.status !== "REFUNDED");
  if (sub === "cancelled") return list.filter((o) => o.status === "CANCELLED");
  if (sub === "refunded") return list.filter((o) => o.refunded || o.status === "REFUNDED");
  if (sub === "dinein") return list.filter((o) => o.orderType === "DINE_IN");
  if (sub === "takeaway") return list.filter((o) => o.orderType === "TAKE_AWAY");
  if (sub === "delivery") return list.filter((o) => o.orderType === "DELIVERY");
  return list;
}

export function buildReportExport(opts: Options): ReportExport {
  const { view, sub, subLabel, data } = opts;
  const context = `${view.charAt(0).toUpperCase()}${view.slice(1)} · ${subLabel}`;
  const filterLabel = describeFilters(data);

  const sheets: ExportSheet[] = [summarySheet(data, context)];

  const active = activeSheet(view, sub, subLabel, data);
  if (active) sheets.push(active);

  const names = new Set(sheets.map((s) => s.name.toLowerCase()));

  const add = (sheet: ExportSheet | null) => {
    if (!sheet || names.has(sheet.name.toLowerCase())) return;
    names.add(sheet.name.toLowerCase());
    sheets.push(sheet);
  };

  add(dailySheet(data));
  if (!(view === "orders" && sub === "all")) add(ordersSheet(data, "All Orders in Period", data.recentOrders, "All orders in period"));
  if (view === "menu" || view === "sales" || view === "pnl") add(menuSheet(data, "Menu Sales"));
  if (view === "menu") add(categorySheet(data));
  if (data.rewards.length > 0) add(rewardsSheet(data));
  if (data.expenses.length > 0) add(expensesSheet(data));
  if (data.notes.length > 0) {
    add({
      name: "Notes",
      columns: [col("note", "Notes & method")],
      rows: data.notes.map((note) => ({ note })),
    });
  }

  // Every sheet carries the same banner so a printed or emailed tab stands alone.
  const subtitle = `${data.restaurant} · ${data.from} → ${data.to} (${data.timezone}) · ${filterLabel}`;
  for (const sheet of sheets) sheet.header = { title: `Lexcore Solutions — ${sheet.name}`, subtitle };

  const meta = [
    { label: "Branch", value: data.restaurant },
    { label: "Period", value: `${data.from} → ${data.to} (${data.days} days, ${data.timezone})` },
    { label: "Filters", value: filterLabel },
  ];

  return { sheets, meta, notes: data.notes, filterLabel };
}
