import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/session";

export async function GET() {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const reservations = await prisma.reservation.findMany({
      where: { restaurantId: session.user.restaurantId },
      include: { items: true },
      orderBy: { reservedAt: "desc" },
      take: 50,
    });
    return NextResponse.json({ reservations });
  } catch (e) {
    console.error("[reservations GET]", e);
    return NextResponse.json({ error: "Could not load reservations." }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
    const customerPhone = typeof body.customerPhone === "string" ? body.customerPhone.trim() : "";
    const reservedAtRaw = typeof body.reservedAt === "string" ? body.reservedAt : "";
    const advancePayment = Number(body.advancePayment);

    if (!customerName || customerName.length > 100) {
      return NextResponse.json({ error: "Customer name is required." }, { status: 400 });
    }
    if (!customerPhone || customerPhone.length > 32) {
      return NextResponse.json({ error: "Customer phone number is required." }, { status: 400 });
    }

    const reservedAt = new Date(reservedAtRaw);
    if (!reservedAtRaw || Number.isNaN(reservedAt.getTime())) {
      return NextResponse.json({ error: "Valid reservation date & time is required." }, { status: 400 });
    }

    type LineInput = { menuItemId: string; quantity: number };
    const lines: LineInput[] = Array.isArray(body.items)
      ? body.items
          .map((row: { menuItemId?: unknown; quantity?: unknown }) => ({
            menuItemId: typeof row.menuItemId === "string" ? row.menuItemId : "",
            quantity: Math.max(1, Math.floor(Number(row.quantity) || 1)),
          }))
          .filter((row: LineInput) => row.menuItemId)
      : [];

    if (lines.length === 0) {
      return NextResponse.json({ error: "Select at least one menu item." }, { status: 400 });
    }

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: session.user.restaurantId },
      select: { id: true, name: true, phone: true, address: true },
    });
    if (!restaurant) {
      return NextResponse.json({ error: "Restaurant not found" }, { status: 404 });
    }

    const menuItems = await prisma.menuItem.findMany({
      where: {
        id: { in: lines.map((l) => l.menuItemId) },
        restaurantId: restaurant.id,
        available: true,
      },
    });
    if (menuItems.length !== new Set(lines.map((l) => l.menuItemId)).size) {
      return NextResponse.json({ error: "Menu item not found or unavailable" }, { status: 404 });
    }

    const byId = new Map(menuItems.map((m) => [m.id, m]));
    const priced = lines.map((line) => {
      const item = byId.get(line.menuItemId)!;
      const unitPrice = item.price;
      const subtotal = unitPrice * line.quantity;
      return {
        menuItemId: item.id,
        itemName: item.name,
        quantity: line.quantity,
        unitPrice,
        subtotal,
      };
    });

    const totalAmount = priced.reduce((sum, row) => sum + row.subtotal, 0);
    if (!Number.isFinite(advancePayment) || advancePayment < 0) {
      return NextResponse.json({ error: "Advance payment must be zero or greater." }, { status: 400 });
    }
    if (advancePayment > totalAmount + 0.001) {
      return NextResponse.json(
        { error: "Advance payment cannot exceed the total order amount." },
        { status: 400 }
      );
    }

    const remainingPayment = Math.round((totalAmount - advancePayment) * 100) / 100;

    const reservation = await prisma.reservation.create({
      data: {
        restaurantId: restaurant.id,
        customerName,
        customerPhone,
        reservedAt,
        totalAmount,
        advancePayment,
        remainingPayment,
        status: "CONFIRMED",
        items: {
          create: priced.map((row) => ({
            menuItemId: row.menuItemId,
            itemName: row.itemName,
            quantity: row.quantity,
            unitPrice: row.unitPrice,
            subtotal: row.subtotal,
          })),
        },
      },
      include: { items: true },
    });

    // Link / create customer record for the phone without wiping existing history.
    let customer = await prisma.customer.findFirst({
      where: { restaurantId: restaurant.id, phone: customerPhone },
      orderBy: { createdAt: "asc" },
    });
    if (!customer) {
      customer = await prisma.customer.create({
        data: {
          restaurantId: restaurant.id,
          name: customerName,
          phone: customerPhone,
        },
      });
    }

    return NextResponse.json({
      reservation,
      restaurant,
      customer,
    });
  } catch (e) {
    console.error("[reservations POST]", e);
    return NextResponse.json({ error: "Could not save reservation." }, { status: 503 });
  }
}
