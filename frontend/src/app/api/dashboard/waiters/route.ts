import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaff } from "@/lib/session";
import { dayKey, endOfDay, priceOrder, startOfDay } from "@/lib/reportEngine";

const nameSchema = z.string().trim().min(1).max(100);

const RANGES = ["today", "tomorrow", "all"] as const;
type Range = (typeof RANGES)[number];

/** Business-day window (PKT) for the requested filter; `all` has no window. */
function periodFor(range: Range) {
  if (range === "all") return null;
  const today = dayKey(new Date());
  const day =
    range === "today"
      ? today
      : new Date(Date.parse(`${today}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
  return { gte: startOfDay(day), lte: endOfDay(day), day };
}

function uniqueViolation(e: unknown) {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}

export async function GET(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const raw = new URL(request.url).searchParams.get("range") ?? "today";
  const range: Range = (RANGES as readonly string[]).includes(raw) ? (raw as Range) : "today";
  const period = periodFor(range);

  const waiters = await prisma.waiter.findMany({
    where: { restaurantId: session.user.restaurantId },
    select: { id: true, name: true, active: true, createdAt: true },
    orderBy: { createdAt: "asc" },
  });

  // A completed order is one that reached the reports ledger without a refund,
  // counted with the same money maths the bill and reports use.
  const served = await prisma.order.findMany({
    where: {
      restaurantId: session.user.restaurantId,
      waiterId: { not: null },
      status: { in: ["COMPLETED", "REPORTED"] },
      payments: { none: { status: "REFUNDED" } },
      ...(period ? { createdAt: { gte: period.gte, lte: period.lte } } : {}),
    },
    select: {
      waiterId: true,
      total: true,
      discountTotal: true,
      rewardPoints: true,
      rewardName: true,
      items: { select: { subtotal: true } },
    },
  });

  const stats = new Map<string, { orders: number; revenue: number }>();
  for (const order of served) {
    const key = order.waiterId as string;
    const current = stats.get(key) ?? { orders: 0, revenue: 0 };
    current.orders += 1;
    current.revenue += priceOrder(order).charged;
    stats.set(key, current);
  }

  return NextResponse.json({
    waiters: waiters.map((w) => ({
      ...w,
      orders: stats.get(w.id)?.orders ?? 0,
      revenue: Math.round((stats.get(w.id)?.revenue ?? 0) * 100) / 100,
    })),
    range,
    period: period ? { day: period.day } : null,
    totals: {
      orders: served.length,
      revenue: Math.round(served.reduce((sum, o) => sum + priceOrder(o).charged, 0) * 100) / 100,
    },
  });
}

export async function POST(request: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = nameSchema.safeParse((await request.json())?.name);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter the waiter's name (1-100 characters)." }, { status: 400 });
  }

  try {
    const waiter = await prisma.waiter.create({
      data: { restaurantId: session.user.restaurantId, name: parsed.data },
      select: { id: true, name: true, active: true, createdAt: true },
    });
    return NextResponse.json({ waiter }, { status: 201 });
  } catch (e) {
    if (uniqueViolation(e)) {
      return NextResponse.json({ error: "A waiter with this name already exists." }, { status: 409 });
    }
    throw e;
  }
}

export async function PATCH(request: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json()) as { id?: unknown; name?: unknown };
  const id = typeof body.id === "string" ? body.id : "";
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }
  const parsed = nameSchema.safeParse(body.name);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter the waiter's name (1-100 characters)." }, { status: 400 });
  }

  const existing = await prisma.waiter.findFirst({
    where: { id, restaurantId: session.user.restaurantId },
    select: { id: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Waiter not found." }, { status: 404 });
  }

  try {
    const waiter = await prisma.waiter.update({
      where: { id },
      data: { name: parsed.data },
      select: { id: true, name: true, active: true, createdAt: true },
    });
    return NextResponse.json({ waiter });
  } catch (e) {
    if (uniqueViolation(e)) {
      return NextResponse.json({ error: "A waiter with this name already exists." }, { status: 409 });
    }
    throw e;
  }
}

export async function DELETE(request: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const id = new URL(request.url).searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  const existing = await prisma.waiter.findFirst({
    where: { id, restaurantId: session.user.restaurantId },
    select: { id: true },
  });
  if (!existing) {
    return NextResponse.json({ error: "Waiter not found." }, { status: 404 });
  }

  // Orders keep their `servedByName` snapshot, so bills and history stay accurate.
  await prisma.waiter.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
