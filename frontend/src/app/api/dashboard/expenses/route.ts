import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdmin, requireStaff } from "@/lib/session";
import { reportsUnlockedFor } from "@/lib/reportsPin";

const schema = z.object({
  category: z.string().trim().min(1).max(80),
  amount: z.number().positive(),
  note: z.string().trim().max(300).optional().nullable(),
  incurredAt: z.string().optional(),
});

export async function GET(request: Request) {
  const session = await requireStaff();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await reportsUnlockedFor(session.user.restaurantId))) {
    return NextResponse.json({ error: "Reports PIN required" }, { status: 403 });
  }
  const { searchParams } = new URL(request.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const expenses = await prisma.expense.findMany({
    where: {
      restaurantId: session.user.restaurantId,
      ...(from && to
        ? {
            incurredAt: {
              gte: new Date(`${from}T00:00:00`),
              lte: new Date(`${to}T23:59:59`),
            },
          }
        : {}),
    },
    orderBy: { incurredAt: "desc" },
  });
  return NextResponse.json({ expenses });
}

export async function POST(request: Request) {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Admin only" }, { status: 403 });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid expense" }, { status: 400 });
  }
  const expense = await prisma.expense.create({
    data: {
      restaurantId: session.user.restaurantId,
      category: parsed.data.category,
      amount: parsed.data.amount,
      note: parsed.data.note || null,
      incurredAt: parsed.data.incurredAt ? new Date(parsed.data.incurredAt) : new Date(),
    },
  });
  return NextResponse.json({ expense }, { status: 201 });
}

export async function DELETE(request: Request) {
  const session = await requireAdmin();
  if (!session) return NextResponse.json({ error: "Admin only" }, { status: 403 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const existing = await prisma.expense.findFirst({
    where: { id, restaurantId: session.user.restaurantId },
  });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await prisma.expense.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
