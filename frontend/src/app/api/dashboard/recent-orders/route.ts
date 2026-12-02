import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { moveExpiredReservations } from "@/lib/reservation-archive";
import { requireStaff } from "@/lib/session";
import { pakistanDayRange } from "@/lib/timezone";

type FeedKind = "ALL" | "RESERVATION" | "DINE_IN" | "TAKE_AWAY";

export async function GET(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = new URL(request.url).searchParams;
  const rawKind = params.get("kind") ?? "ALL";
  const kind: FeedKind = ["ALL", "RESERVATION", "DINE_IN", "TAKE_AWAY"].includes(rawKind)
    ? (rawKind as FeedKind)
    : "ALL";
  const search = params.get("search")?.trim() ?? "";
  const date = params.get("date")?.trim() ?? "";
  const range = date ? pakistanDayRange(date) : null;
  if (date && !range) {
    return NextResponse.json({ error: "Enter a valid date." }, { status: 400 });
  }
  const restaurantId = session.user.restaurantId;
  // Safety net when Vercel Hobby cannot run sub-daily crons: archive on feed load.
  try {
    await moveExpiredReservations(restaurantId);
  } catch (archiveError) {
    console.warn("[dashboard/recent-orders] archive skipped:", archiveError);
  }
  const searchOrder = search
    ? {
        OR: [
          { orderNumber: { contains: search, mode: "insensitive" as const } },
          { customerName: { contains: search, mode: "insensitive" as const } },
          { customerPhone: { contains: search, mode: "insensitive" as const } },
          { customerEmail: { contains: search, mode: "insensitive" as const } },
        ],
      }
    : {};
  const searchReservation = search
    ? {
        OR: [
          { orderNumber: { contains: search, mode: "insensitive" as const } },
          { customerName: { contains: search, mode: "insensitive" as const } },
          { customerPhone: { contains: search, mode: "insensitive" as const } },
          { roomName: { contains: search, mode: "insensitive" as const } },
        ],
      }
    : {};

  try {
    const [orders, reservations, restaurant] = await Promise.all([
      kind === "RESERVATION"
        ? Promise.resolve([])
        : prisma.order.findMany({
            where: {
              restaurantId,
              NOT: { status: { in: ["CANCELLED", "REFUNDED"] } },
              ...(kind === "DINE_IN" || kind === "TAKE_AWAY" ? { orderType: kind } : {}),
              ...(range ? { createdAt: { gte: range.start, lte: range.end } } : {}),
              ...searchOrder,
            },
            include: {
              items: true,
              table: { select: { tableNumber: true } },
              payments: {
                where: { status: "PAID" },
                select: { amount: true, method: true, createdAt: true },
                orderBy: { createdAt: "asc" },
              },
            },
            orderBy: { createdAt: "desc" },
            take: 200,
          }),
      kind === "DINE_IN" || kind === "TAKE_AWAY"
        ? Promise.resolve([])
        : prisma.reservation.findMany({
            where: {
              restaurantId,
              movedToOrdersAt: { not: null },
              ...(range ? { reservedAt: { gte: range.start, lte: range.end } } : {}),
              ...searchReservation,
            },
            include: { items: true, room: { select: { name: true } } },
            orderBy: { movedToOrdersAt: "desc" },
            take: 200,
          }),
      prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: { name: true, phone: true, address: true },
      }),
    ]);

    const orderRows = orders.map((order) => {
      const paid = order.payments.reduce((sum, payment) => sum + payment.amount, 0);
      return {
        id: order.id,
        kind: "ORDER" as const,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        createdAt: order.createdAt.toISOString(),
        reservedAt: null,
        orderType: order.orderType,
        status: order.status,
        total: order.total,
        foodTotal: order.items.reduce((sum, item) => sum + item.subtotal, 0),
        roomName: null,
        roomPrice: 0,
        paid,
        remaining: Math.max(0, order.total - paid),
        notes: order.specialRequest,
        paymentHistory: JSON.stringify(
          order.payments.map((payment) => ({
            amount: payment.amount,
            method: payment.method,
            at: payment.createdAt.toISOString(),
          }))
        ),
        tableNumber: order.table.tableNumber,
        items: order.items.map((item) => ({
          itemName: item.itemName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          subtotal: item.subtotal,
        })),
      };
    });

    const reservationRows = reservations.map((reservation) => ({
      id: reservation.id,
      kind: "RESERVATION" as const,
      orderNumber:
        reservation.orderNumber ?? `RSV-${reservation.id.slice(-8).toUpperCase()}`,
      customerName: reservation.customerName,
      customerPhone: reservation.customerPhone,
      createdAt: reservation.movedToOrdersAt?.toISOString() ?? reservation.reservedAt.toISOString(),
      reservedAt: reservation.reservedAt.toISOString(),
      orderType: "RESERVATION",
      status: reservation.status,
      total: reservation.totalAmount,
      foodTotal: reservation.foodTotal,
      roomName: reservation.roomName ?? reservation.room?.name ?? null,
      roomPrice: reservation.roomPrice,
      paid: reservation.advancePayment,
      remaining: reservation.remainingPayment,
      notes: reservation.notes,
      paymentHistory: reservation.paymentHistory,
      tableNumber: null,
      items: reservation.items.map((item) => ({
        itemName: item.itemName,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        subtotal: item.subtotal,
      })),
    }));

    const recentOrders = [...orderRows, ...reservationRows].sort(
      (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
    );

    return NextResponse.json({
      orders: recentOrders,
      restaurant: restaurant ?? { name: "Cafe Foodizo", phone: null, address: null },
    });
  } catch (error) {
    console.error("[dashboard/recent-orders]", error);
    return NextResponse.json({ error: "Could not load recent orders." }, { status: 503 });
  }
}
