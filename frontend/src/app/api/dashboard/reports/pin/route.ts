import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/session";
import { hashReportsPin, verifyReportsPinValue } from "@/lib/reportsPin";

export async function GET() {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const restaurant = await prisma.restaurant.findUnique({
    where: { id: session.user.restaurantId },
    select: { reportsPinHash: true },
  });
  return NextResponse.json({
    configured: Boolean(restaurant?.reportsPinHash || process.env.REPORTS_PIN),
    source: restaurant?.reportsPinHash ? "database" : process.env.REPORTS_PIN ? "environment" : "none",
  });
}

export async function POST(request: Request) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const currentPin = typeof body?.currentPin === "string" ? body.currentPin.trim() : "";
  const newPin = typeof body?.newPin === "string" ? body.newPin.trim() : "";

  if (!/^\d{4,8}$/.test(newPin)) {
    return NextResponse.json({ error: "New PIN must be 4–8 digits." }, { status: 400 });
  }

  const restaurant = await prisma.restaurant.findUnique({
    where: { id: session.user.restaurantId },
    select: { reportsPinHash: true },
  });

  const hasExisting = Boolean(restaurant?.reportsPinHash || process.env.REPORTS_PIN);
  if (hasExisting) {
    const matches = await verifyReportsPinValue(currentPin, restaurant?.reportsPinHash);
    if (!matches) {
      return NextResponse.json({ error: "Current PIN is incorrect." }, { status: 401 });
    }
  }

  const reportsPinHash = await hashReportsPin(newPin);
  await prisma.restaurant.update({
    where: { id: session.user.restaurantId },
    data: { reportsPinHash },
  });

  return NextResponse.json({ ok: true });
}
