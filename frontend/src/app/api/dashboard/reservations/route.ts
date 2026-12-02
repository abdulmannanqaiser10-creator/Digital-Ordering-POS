import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateReservationOrderNumber } from "@/lib/orders";
import { buildReservationSpecialRequest } from "@/lib/reservation-order";
import { requireAdmin, requireStaff } from "@/lib/session";
import { moveExpiredReservations } from "@/lib/reservation-archive";
import {
  isReservationExpired,
  pakistanDateKey,
  pakistanDayRange,
} from "@/lib/timezone";

const DEFAULT_ROOMS: { name: string; price: number; sortOrder: number }[] = [
  { name: "Room 1", price: 10000, sortOrder: 1 },
  { name: "Room 2", price: 15000, sortOrder: 2 },
  { name: "Room 3", price: 20000, sortOrder: 3 },
];

const ACTIVE_BOOKING_STATUSES = ["RESERVED", "CONFIRMED", "PENDING", "PARTIAL"] as const;

type PaymentHistoryEntry = {
  amount: number;
  method: string;
  at: string;
  note?: string;
};

function parsePaymentHistory(raw: string | null | undefined): PaymentHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (row): row is PaymentHistoryEntry =>
        typeof row === "object" &&
        row !== null &&
        typeof (row as PaymentHistoryEntry).amount === "number" &&
        typeof (row as PaymentHistoryEntry).method === "string" &&
        typeof (row as PaymentHistoryEntry).at === "string"
    );
  } catch {
    return [];
  }
}

function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}

async function ensureDefaultRooms(restaurantId: string) {
  try {
    const count = await prisma.privateRoom.count({ where: { restaurantId } });
    if (count > 0) return;
    await prisma.privateRoom.createMany({
      data: DEFAULT_ROOMS.map((r) => ({ ...r, restaurantId, active: true })),
    });
  } catch (e) {
    console.warn("[reservations] ensureDefaultRooms skipped:", e);
  }
}

async function bookedRoomIdsForDay(restaurantId: string, dayKey: string): Promise<string[]> {
  const reservations = await prisma.reservation.findMany({
    where: {
      restaurantId,
      roomId: { not: null },
      status: { in: [...ACTIVE_BOOKING_STATUSES] },
    },
    select: { roomId: true, reservedAt: true },
  });
  const ids = new Set<string>();
  for (const r of reservations) {
    if (r.roomId && pakistanDateKey(r.reservedAt) === dayKey) {
      ids.add(r.roomId);
    }
  }
  return [...ids];
}

async function assertRoomAvailable(
  restaurantId: string,
  roomId: string,
  reservedAt: Date,
  excludeReservationId?: string
) {
  const dayKey = pakistanDateKey(reservedAt);
  const conflicts = await prisma.reservation.findMany({
    where: {
      restaurantId,
      roomId,
      status: { in: [...ACTIVE_BOOKING_STATUSES] },
      ...(excludeReservationId ? { id: { not: excludeReservationId } } : {}),
    },
    select: { id: true, reservedAt: true },
  });
  const clash = conflicts.some((c) => pakistanDateKey(c.reservedAt) === dayKey);
  if (clash) {
    throw new Error("ROOM_BOOKED");
  }
}

export async function GET(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const restaurantId = session.user.restaurantId;
    await ensureDefaultRooms(restaurantId);
    await moveExpiredReservations(restaurantId);

    const url = new URL(request.url);
    const dateQuery = url.searchParams.get("date")?.trim() ?? "";

    const [reservations, rooms] = await Promise.all([
      prisma.reservation.findMany({
        where: { restaurantId },
        include: { items: true, room: true },
        orderBy: { reservedAt: "desc" },
        take: 200,
      }),
      prisma.privateRoom.findMany({
        where: { restaurantId },
        orderBy: { sortOrder: "asc" },
      }),
    ]);

    const now = new Date();
    const todayKey = pakistanDateKey(now);

    let todayCount = 0;
    let upcomingCount = 0;
    let totalAdvance = 0;
    let pendingBalance = 0;

    for (const r of reservations) {
      const archived =
        Boolean(r.movedToOrdersAt) || isReservationExpired(r.reservedAt, now);
      const dayKey = pakistanDateKey(r.reservedAt);
      // Active-list stats (exclude moved/expired so dashboard cards match All Reservations).
      if (!archived) {
        if (dayKey === todayKey) todayCount += 1;
        if (r.reservedAt > now && !["COMPLETED", "CANCELLED"].includes(r.status)) {
          upcomingCount += 1;
        }
      }
      // Money totals stay correct after archive (no Order duplicate — still on Reservation).
      totalAdvance += r.advancePayment;
      if (!["COMPLETED", "CANCELLED"].includes(r.status)) {
        pendingBalance += r.remainingPayment;
      }
    }

    const stats = {
      todayCount,
      upcomingCount,
      totalAdvance: Math.round(totalAdvance * 100) / 100,
      pendingBalance: Math.round(pendingBalance * 100) / 100,
    };

    let bookedRoomIds: string[] = [];
    if (dateQuery) {
      const range = pakistanDayRange(dateQuery);
      if (range) {
        bookedRoomIds = await bookedRoomIdsForDay(restaurantId, dateQuery);
      }
    } else {
      bookedRoomIds = await bookedRoomIdsForDay(restaurantId, todayKey);
    }

    return NextResponse.json({
      reservations: reservations.filter(
        (reservation) =>
          !reservation.movedToOrdersAt &&
          !isReservationExpired(reservation.reservedAt, now)
      ),
      rooms,
      stats,
      bookedRoomIds,
    });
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
    const roomId = typeof body.roomId === "string" ? body.roomId : "";
    const guestCount =
      body.guestCount != null && body.guestCount !== ""
        ? Math.max(1, Math.floor(Number(body.guestCount)))
        : null;
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : null;
    const advancePayment = Number(body.advancePayment);

    if (!customerName || customerName.length > 100) {
      return NextResponse.json({ error: "Customer name is required." }, { status: 400 });
    }

    const phoneDigits = normalizePhoneDigits(customerPhone);
    if (phoneDigits.length < 10) {
      return NextResponse.json(
        { error: "Customer phone must have at least 10 digits." },
        { status: 400 }
      );
    }

    const reservedAt = new Date(reservedAtRaw);
    if (!reservedAtRaw || Number.isNaN(reservedAt.getTime())) {
      return NextResponse.json({ error: "Valid reservation date & time is required." }, { status: 400 });
    }
    if (reservedAt.getTime() < Date.now() - 60_000) {
      return NextResponse.json({ error: "Reservation cannot be in the past." }, { status: 400 });
    }

    if (!roomId) {
      return NextResponse.json({ error: "Select a private room." }, { status: 400 });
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

    await ensureDefaultRooms(restaurant.id);

    const room = await prisma.privateRoom.findFirst({
      where: { id: roomId, restaurantId: restaurant.id, active: true },
    });
    if (!room) {
      return NextResponse.json({ error: "Room not found or inactive." }, { status: 404 });
    }

    try {
      await assertRoomAvailable(restaurant.id, roomId, reservedAt);
    } catch (e) {
      if (e instanceof Error && e.message === "ROOM_BOOKED") {
        return NextResponse.json(
          { error: "This room is already booked for the selected day." },
          { status: 409 }
        );
      }
      throw e;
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

    const foodTotal = Math.round(priced.reduce((sum, row) => sum + row.subtotal, 0) * 100) / 100;
    const roomPrice = room.price;
    const grandTotal = Math.round((foodTotal + roomPrice) * 100) / 100;

    if (!Number.isFinite(advancePayment) || advancePayment < 0) {
      return NextResponse.json({ error: "Advance payment must be zero or greater." }, { status: 400 });
    }
    if (advancePayment > grandTotal + 0.001) {
      return NextResponse.json(
        { error: "Advance payment cannot exceed the grand total." },
        { status: 400 }
      );
    }

    const remainingPayment = Math.round((grandTotal - advancePayment) * 100) / 100;
    const orderNumber = await generateReservationOrderNumber(restaurant.id);

    const paymentHistory: PaymentHistoryEntry[] =
      advancePayment > 0
        ? [
            {
              amount: advancePayment,
              method: typeof body.paymentMethod === "string" ? body.paymentMethod : "CASH",
              at: new Date().toISOString(),
              note: "Initial advance",
            },
          ]
        : [];

    const table = await prisma.table.findFirst({
      where: { restaurantId: restaurant.id },
      orderBy: { tableNumber: "asc" },
    });
    if (!table) {
      return NextResponse.json(
        { error: "Create at least one table before saving reservation orders." },
        { status: 400 }
      );
    }

    const specialRequest = buildReservationSpecialRequest({
      roomName: room.name,
      reservedAt,
      notes,
      roomPrice,
    });

    const { reservation, order } = await prisma.$transaction(async (tx) => {
      let customer = await tx.customer.findFirst({
        where: { restaurantId: restaurant.id, phone: customerPhone },
        orderBy: { createdAt: "asc" },
      });
      if (!customer) {
        customer = await tx.customer.create({
          data: {
            restaurantId: restaurant.id,
            name: customerName,
            phone: customerPhone,
          },
        });
      } else if (customer.name !== customerName) {
        customer = await tx.customer.update({
          where: { id: customer.id },
          data: { name: customerName },
        });
      }

      const created = await tx.reservation.create({
        data: {
          restaurantId: restaurant.id,
          orderNumber,
          customerName,
          customerPhone,
          reservedAt,
          totalAmount: grandTotal,
          foodTotal,
          roomId: room.id,
          roomName: room.name,
          roomPrice,
          guestCount,
          notes,
          paymentHistory: paymentHistory.length ? JSON.stringify(paymentHistory) : null,
          advancePayment,
          remainingPayment,
          status: "RESERVED",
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
        include: { items: true, room: true },
      });

      // Linked POS Order so reservation appears in Recent Orders → All / Reported.
      // Unique reservationId prevents duplicate Orders on retries.
      const linkedOrder = await tx.order.create({
        data: {
          restaurantId: restaurant.id,
          tableId: table.id,
          customerId: customer.id,
          orderNumber,
          customerName,
          customerPhone,
          specialRequest,
          orderType: "RESERVATION",
          // REPORTED: visible in All Orders and Reported (same pattern as walk-in saveToReports).
          status: "REPORTED",
          total: grandTotal,
          reservationId: created.id,
          items: {
            create: [
              ...priced.map((row) => ({
                menuItemId: row.menuItemId,
                itemName: row.itemName,
                quantity: row.quantity,
                unitPrice: row.unitPrice,
                subtotal: row.subtotal,
              })),
              {
                menuItemId: null,
                itemName: `Room · ${room.name}`,
                quantity: 1,
                unitPrice: roomPrice,
                subtotal: roomPrice,
              },
            ],
          },
        },
        include: { items: true, table: true },
      });

      if (advancePayment > 0) {
        await tx.payment.create({
          data: {
            restaurantId: restaurant.id,
            reservationId: created.id,
            orderId: linkedOrder.id,
            amount: advancePayment,
            method: paymentHistory[0]?.method ?? "CASH",
            status: "PAID",
            note: `Reservation ${orderNumber} advance`,
          },
        });
      }

      return { reservation: created, order: linkedOrder, customer };
    });

    return NextResponse.json({
      reservation,
      order,
      restaurant,
    });
  } catch (e) {
    const code =
      e && typeof e === "object" && "code" in e ? (e as { code?: string }).code : undefined;
    if (code === "P2002") {
      return NextResponse.json(
        { error: "This reservation was already saved. Refresh Recent Orders to view it." },
        { status: 409 }
      );
    }
    console.error("[reservations POST]", e);
    return NextResponse.json({ error: "Could not save reservation." }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const action = typeof body.action === "string" ? body.action : "";

    if (action === "updateRooms") {
      const admin = await requireAdmin();
      if (!admin) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }

      const roomsInput = Array.isArray(body.rooms) ? body.rooms : [];
      if (roomsInput.length === 0) {
        return NextResponse.json({ error: "rooms array is required." }, { status: 400 });
      }

      const restaurantId = admin.user.restaurantId;
      const updated = [];

      for (const row of roomsInput) {
        const name = typeof row.name === "string" ? row.name.trim() : "";
        const price = Number(row.price);
        const sortOrder = Math.floor(Number(row.sortOrder) || 0);
        const active = row.active !== false;
        const id = typeof row.id === "string" ? row.id : "";

        if (!name || !Number.isFinite(price) || price < 0) continue;

        if (id) {
          const existing = await prisma.privateRoom.findFirst({
            where: { id, restaurantId },
          });
          if (!existing) continue;
          const room = await prisma.privateRoom.update({
            where: { id },
            data: { name, price, sortOrder, active },
          });
          updated.push(room);
        } else {
          const room = await prisma.privateRoom.create({
            data: { restaurantId, name, price, sortOrder, active },
          });
          updated.push(room);
        }
      }

      return NextResponse.json({ rooms: updated });
    }

    if (action === "updateDetails") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) {
        return NextResponse.json({ error: "id required" }, { status: 400 });
      }

      const existing = await prisma.reservation.findFirst({
        where: { id, restaurantId: session.user.restaurantId },
      });
      if (!existing) {
        return NextResponse.json({ error: "Reservation not found." }, { status: 404 });
      }

      const data: {
        customerName?: string;
        customerPhone?: string;
        notes?: string | null;
        guestCount?: number | null;
      } = {};

      if (typeof body.customerName === "string") {
        const name = body.customerName.trim();
        if (!name) return NextResponse.json({ error: "Customer name is required." }, { status: 400 });
        data.customerName = name;
      }
      if (typeof body.customerPhone === "string") {
        const digits = normalizePhoneDigits(body.customerPhone);
        if (digits.length < 10) {
          return NextResponse.json({ error: "Phone must have at least 10 digits." }, { status: 400 });
        }
        data.customerPhone = body.customerPhone.trim();
      }
      if (body.notes !== undefined) {
        data.notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 500) : null;
      }
      if (body.guestCount !== undefined) {
        data.guestCount =
          body.guestCount == null || body.guestCount === ""
            ? null
            : Math.max(1, Math.floor(Number(body.guestCount)));
      }

      const reservation = await prisma.reservation.update({
        where: { id },
        data,
        include: { items: true, room: true },
      });
      return NextResponse.json({ reservation });
    }

    if (action === "addPayment") {
      const id = typeof body.id === "string" ? body.id : "";
      const amount = Number(body.amount);
      const method = typeof body.method === "string" ? body.method : "CASH";

      if (!id) {
        return NextResponse.json({ error: "id required" }, { status: 400 });
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        return NextResponse.json({ error: "Payment amount must be greater than zero." }, { status: 400 });
      }

      const existing = await prisma.reservation.findFirst({
        where: { id, restaurantId: session.user.restaurantId },
      });
      if (!existing) {
        return NextResponse.json({ error: "Reservation not found." }, { status: 404 });
      }
      if (["COMPLETED", "CANCELLED"].includes(existing.status)) {
        return NextResponse.json({ error: "This reservation is closed." }, { status: 400 });
      }
      if (amount > existing.remainingPayment + 0.001) {
        return NextResponse.json(
          { error: "Payment exceeds the remaining balance." },
          { status: 400 }
        );
      }

      const history = parsePaymentHistory(existing.paymentHistory);
      history.push({
        amount,
        method,
        at: new Date().toISOString(),
        note: typeof body.note === "string" ? body.note.trim().slice(0, 200) : undefined,
      });

      const advancePayment = Math.round((existing.advancePayment + amount) * 100) / 100;
      const remainingPayment = Math.round((existing.totalAmount - advancePayment) * 100) / 100;
      const status = remainingPayment <= 0 ? "COMPLETED" : "PARTIAL";

      const reservation = await prisma.$transaction(async (tx) => {
        const updated = await tx.reservation.update({
          where: { id },
          data: {
            advancePayment,
            remainingPayment,
            paymentHistory: JSON.stringify(history),
            status,
          },
          include: { items: true, room: true },
        });

        await tx.payment.create({
          data: {
            restaurantId: session.user.restaurantId,
            reservationId: id,
            amount,
            method,
            status: "PAID",
            note: `Reservation ${existing.orderNumber ?? id} payment`,
          },
        });

        return updated;
      });

      return NextResponse.json({ reservation });
    }

    if (action === "complete") {
      const id = typeof body.id === "string" ? body.id : "";
      if (!id) {
        return NextResponse.json({ error: "id required" }, { status: 400 });
      }

      const existing = await prisma.reservation.findFirst({
        where: { id, restaurantId: session.user.restaurantId },
        include: { items: true, room: true },
      });
      if (!existing) {
        return NextResponse.json({ error: "Reservation not found." }, { status: 404 });
      }

      if (existing.remainingPayment > 0.001) {
        return NextResponse.json(
          {
            error: "Pay the remaining balance before completing, or use Add Payment.",
            remainingPayment: existing.remainingPayment,
          },
          { status: 400 }
        );
      }

      const reservation = await prisma.reservation.update({
        where: { id },
        data: { status: "COMPLETED" },
        include: { items: true, room: true },
      });

      const restaurant = await prisma.restaurant.findUnique({
        where: { id: session.user.restaurantId },
        select: { id: true, name: true, phone: true, address: true },
      });

      return NextResponse.json({ reservation, restaurant, readyToPrint: true });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    console.error("[reservations PATCH]", e);
    return NextResponse.json({ error: "Could not update reservation." }, { status: 503 });
  }
}