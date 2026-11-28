import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";
import { reportsUnlockedFor } from "@/lib/reportsPin";
import {
  MAX_RANGE_DAYS,
  buildReportPayload,
  isDayString,
  rangeForPreset,
  type LoadedOrder,
} from "@/lib/reportEngine";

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

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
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

  const fromParam = searchParams.get("from") ?? "";
  const toParam = searchParams.get("to") ?? "";
  const orderType = searchParams.get("orderType") ?? "";
  const paymentMethod = searchParams.get("paymentMethod") ?? "";
  const status = searchParams.get("status") ?? "";
  const preset = searchParams.get("preset") ?? "";

  if (preset === "custom" && (!isDayString(fromParam) || !isDayString(toParam))) {
    return badRequest("Pick both a start date and an end date for a custom range (YYYY-MM-DD).");
  }

  const range = rangeForPreset(preset || report, fromParam, toParam);
  if (Number.isNaN(range.from.getTime()) || Number.isNaN(range.to.getTime())) {
    return badRequest("The date range is not valid. Pick dates in YYYY-MM-DD format.");
  }
  if (range.days > MAX_RANGE_DAYS) {
    return badRequest(`That range spans ${range.days} days. Reports are limited to ${MAX_RANGE_DAYS} days (2 years) at a time.`);
  }

  let restaurant: { id: string; name: string } | null;
  let orders: LoadedOrder[];
  let staff: { id: string; name: string; role: string }[];
  let expenses: { id: string; category: string; amount: number; note: string | null; incurredAt: Date }[];
  try {
    [restaurant, orders, staff, expenses] = await Promise.all([
      prisma.restaurant.findUnique({
        where: { id: session.user.restaurantId },
        select: { id: true, name: true },
      }),
      prisma.order.findMany({
        where: {
          restaurantId: session.user.restaurantId,
          createdAt: { gte: range.from, lte: range.to },
        },
        include: {
          items: { include: { menuItem: { include: { category: { select: { name: true } } } } } },
          table: { select: { tableNumber: true } },
          payments: true,
        },
        orderBy: { createdAt: "desc" },
      }) as Promise<LoadedOrder[]>,
      prisma.waiter
        .findMany({
          where: { restaurantId: session.user.restaurantId },
          select: { id: true, name: true },
        })
        .then((rows) => rows.map((row) => ({ ...row, role: "Waiter" }))),
      prisma.expense.findMany({
        where: {
          restaurantId: session.user.restaurantId,
          incurredAt: { gte: range.from, lte: range.to },
        },
        orderBy: { incurredAt: "desc" },
      }),
    ]);
  } catch (e) {
    console.error("reports: database query failed", e);
    return NextResponse.json(
      { error: "The server could not read report data from the database. Please try again in a moment." },
      { status: 503 }
    );
  }

  return NextResponse.json(
    buildReportPayload({
      view,
      report,
      range,
      preset: preset || report,
      filters: { orderType, paymentMethod, status },
      restaurantName: restaurant?.name ?? null,
      orders,
      staff,
      expenses,
    })
  );
}
