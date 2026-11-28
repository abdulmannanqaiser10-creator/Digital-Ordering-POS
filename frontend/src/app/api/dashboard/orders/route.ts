import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateOrderNumber } from "@/lib/orders";
import { requireStaff } from "@/lib/session";
import { isReportedOrder, nextStatus, ORDER_STATUSES, statusLabel, WALKIN_CUSTOMER_NAME } from "@/lib/utils";
import { awardLoyaltyPoints, reverseOrderLoyaltyPoints } from "@/lib/loyalty";

class InsufficientStockError extends Error {
  constructor(itemName: string) {
    super(`Insufficient stock for ${itemName}`);
    this.name = "InsufficientStockError";
  }
}

class AmbiguousCustomerPhoneError extends Error {}

class InvalidWaiterError extends Error {}

/** A stored reward discount survives item edits — re-deriving it from items alone would restore the full price. */
function totalAfterDiscount(items: { subtotal: number }[], discountTotal: number) {
  return Math.max(0, items.reduce((sum, item) => sum + item.subtotal, 0) - discountTotal);
}

/**
 * Resolve the waiter picked in the print dialog. Only waiters of the logged-in
 * restaurant can be linked, so another tenant's id cannot be injected from the client.
 */
async function resolveWaiter(restaurantId: string, waiterId: unknown) {
  if (waiterId == null || waiterId === "") return null;
  if (typeof waiterId !== "string") throw new InvalidWaiterError();
  const waiter = await prisma.waiter.findFirst({
    where: { id: waiterId, restaurantId },
    select: { id: true, name: true },
  });
  if (!waiter) throw new InvalidWaiterError();
  return waiter;
}

/**
 * Create a walk-in customer order from existing menu item(s).
 * Supports single item `{ menuItemId, quantity }` or cart `{ items: [{ menuItemId, quantity }] }`.
 * Uses existing order/item pricing fields — does not alter table-based order flow.
 */
export async function POST(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const walkingCustomer = body.walkingCustomer === true;

    if (!walkingCustomer) {
      return NextResponse.json(
        { error: "Only walk-in customer order creation is supported here" },
        { status: 400 }
      );
    }

    if (
      (body.customerName != null && typeof body.customerName !== "string") ||
      (body.customerPhone != null && typeof body.customerPhone !== "string")
    ) {
      return NextResponse.json({ error: "Customer name and phone must be text." }, { status: 400 });
    }
    const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";
    const customerPhone = typeof body.customerPhone === "string" ? body.customerPhone.trim() : "";
    if (customerName.length > 100 || customerPhone.length > 32) {
      return NextResponse.json({ error: "Customer name or phone is too long." }, { status: 400 });
    }
    if (customerPhone && !customerName) {
      return NextResponse.json(
        { error: "Enter the customer's name to link this order to a phone number." },
        { status: 400 }
      );
    }

    type LineInput = { menuItemId: string; quantity: number };
    let lines: LineInput[] = [];

    if (Array.isArray(body.items) && body.items.length > 0) {
      lines = body.items
        .map((row: { menuItemId?: unknown; quantity?: unknown }) => ({
          menuItemId: typeof row.menuItemId === "string" ? row.menuItemId : "",
          quantity: Math.max(1, Math.floor(Number(row.quantity) || 1)),
        }))
        .filter((row: LineInput) => row.menuItemId);
    } else {
      const menuItemId = typeof body.menuItemId === "string" ? body.menuItemId : "";
      const quantity = Math.max(1, Math.floor(Number(body.quantity) || 1));
      if (menuItemId) {
        lines = [{ menuItemId, quantity }];
      }
    }

    if (lines.length === 0) {
      return NextResponse.json({ error: "menuItemId required" }, { status: 400 });
    }

    const restaurant = await prisma.restaurant.findUnique({
      where: { id: session.user.restaurantId },
      select: { id: true, name: true, phone: true, address: true, slug: true },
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
    const orderItems = lines.map((line) => {
      const menuItem = byId.get(line.menuItemId)!;
      const unitPrice = menuItem.price;
      const subtotal = line.quantity * unitPrice;
      return {
        menuItemId: menuItem.id,
        itemName: menuItem.name,
        quantity: line.quantity,
        unitPrice,
        subtotal,
      };
    });
    const grossTotal = orderItems.reduce((sum, i) => sum + i.subtotal, 0);
    const discountTotal = Math.min(
      Math.max(0, Math.round(Number(body.discountTotal) || 0)),
      grossTotal
    );
    const rewardPoints =
      body.rewardPoints == null ? null : Math.max(0, Math.floor(Number(body.rewardPoints) || 0));
    const rewardName =
      typeof body.rewardName === "string" && body.rewardName.trim()
        ? body.rewardName.trim().slice(0, 120)
        : null;
    if (body.discountTotal != null && !Number.isFinite(Number(body.discountTotal))) {
      return NextResponse.json({ error: "Discount must be a number." }, { status: 400 });
    }
    const total = Math.max(0, grossTotal - discountTotal);
    const waiter = await resolveWaiter(restaurant.id, body.waiterId);

    const table = await prisma.table.findFirst({
      where: { restaurantId: restaurant.id },
      orderBy: { tableNumber: "asc" },
    });
    if (!table) {
      return NextResponse.json(
        { error: "Create at least one table before taking walk-in customer orders" },
        { status: 400 }
      );
    }

    // saveToReports: create as REPORTED so it appears in Reports only (not Kitchen).
    const saveToReports = body.saveToReports === true;

    const stockDeductions = new Map<string, number>();
    for (const line of lines) {
      stockDeductions.set(
        line.menuItemId,
        (stockDeductions.get(line.menuItemId) ?? 0) + line.quantity
      );
    }

    // Retry briefly on rare concurrent orderNumber collisions (P2002).
    const order = await (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const orderNumber = await generateOrderNumber(restaurant.id, restaurant.slug);
        try {
          return await prisma.$transaction(async (tx) => {
            for (const [menuItemId, quantity] of stockDeductions) {
              const menuItem = byId.get(menuItemId)!;
              if (menuItem.stockQty === null) continue;

              const updated = await tx.menuItem.updateMany({
                where: {
                  id: menuItemId,
                  restaurantId: restaurant.id,
                  stockQty: { gte: quantity },
                },
                data: { stockQty: { decrement: quantity } },
              });
              if (updated.count !== 1) throw new InsufficientStockError(menuItem.name);
            }

            let customer: { id: string; name: string } | null = null;
            if (customerPhone) {
              const customers = await tx.customer.findMany({
                where: { restaurantId: restaurant.id, phone: customerPhone },
                select: { id: true, name: true },
                orderBy: { createdAt: "asc" },
                take: 2,
              });
              if (customers.length > 1) throw new AmbiguousCustomerPhoneError();
              customer = customers[0] ?? null;
              if (!customer) {
                customer = await tx.customer.create({
                  data: { restaurantId: restaurant.id, name: customerName, phone: customerPhone },
                  select: { id: true, name: true },
                });
              }
            }

            return tx.order.create({
              data: {
                restaurantId: restaurant.id,
                tableId: table.id,
                orderNumber,
                customerId: customer?.id ?? null,
                customerName: customer?.name ?? (customerName || WALKIN_CUSTOMER_NAME),
                orderType: "TAKE_AWAY",
                status: saveToReports ? "REPORTED" : "NEW",
                total,
                discountTotal,
                rewardPoints,
                rewardName,
                servedByName: waiter?.name ?? null,
                waiterId: waiter?.id ?? null,
                items: {
                  create: orderItems,
                },
              },
              include: { items: true, table: true },
            });
          });
        } catch (err) {
          const code =
            err && typeof err === "object" && "code" in err
              ? (err as { code?: string }).code
              : undefined;
          if (code === "P2002" && attempt < 2) continue;
          throw err;
        }
      }
      return null;
    })();

    if (!order) {
      return NextResponse.json({ error: "Failed to create order" }, { status: 500 });
    }

    return NextResponse.json(
      {
        order,
        restaurant: {
          name: restaurant.name,
          phone: restaurant.phone,
          address: restaurant.address,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof InsufficientStockError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof AmbiguousCustomerPhoneError) {
      return NextResponse.json(
        { error: "More than one customer has this phone number. Update the customer records before linking this order." },
        { status: 409 }
      );
    }
    if (error instanceof InvalidWaiterError) {
      return NextResponse.json(
        { error: "Choose a valid waiter for this order." },
        { status: 400 }
      );
    }
    console.error("Create walk-in order error:", error);
    return NextResponse.json({ error: "Failed to create order" }, { status: 500 });
  }
}

/** List orders for the logged-in staff member's restaurant only */
export async function GET(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const since = searchParams.get("since");

  const orders = await prisma.order.findMany({
    where: {
      restaurantId: session.user.restaurantId,
      ...(status && ORDER_STATUSES.includes(status as (typeof ORDER_STATUSES)[number])
        ? { status }
        : {}),
      ...(since ? { updatedAt: { gt: new Date(since) } } : {}),
    },
    include: {
      items: {
        include: {
          menuItem: { select: { imageUrl: true } },
        },
      },
      table: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return NextResponse.json({
    orders: orders.map((order) => ({
      ...order,
      items: order.items.map(({ menuItem, ...item }) => ({
        ...item,
        imageUrl: menuItem?.imageUrl ?? null,
      })),
    })),
    serverTime: new Date().toISOString(),
  });
}

/** Update order status / customer fields / add or remove items */
export async function PATCH(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await request.json();
    const {
      orderId,
      status,
      advance,
      waiterId,
      customerName,
      customerPhone,
      customerEmail,
      specialRequest,
      addItem,
      removeItemId,
      updateItemQty,
    } = body as {
      orderId?: string;
      status?: string;
      advance?: boolean;
      waiterId?: string | null;
      customerName?: string;
      customerPhone?: string;
      customerEmail?: string;
      specialRequest?: string;
      addItem?: { menuItemId: string; quantity: number };
      removeItemId?: string;
      updateItemQty?: { orderItemId: string; quantity: number };
    };

    if (!orderId) {
      return NextResponse.json({ error: "orderId required" }, { status: 400 });
    }

    const order = await prisma.order.findFirst({
      where: { id: orderId, restaurantId: session.user.restaurantId },
      include: { items: true },
    });
    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    // --- Add a menu item to the order ---
    if (addItem) {
      const menuItem = await prisma.menuItem.findFirst({
        where: { id: addItem.menuItemId, restaurantId: session.user.restaurantId },
      });
      if (!menuItem) {
        return NextResponse.json({ error: "Menu item not found" }, { status: 404 });
      }
      const qty = Math.max(1, Math.floor(addItem.quantity));
      const existing = order.items.find((i) => i.menuItemId === menuItem.id);
      if (existing) {
        const newQty = existing.quantity + qty;
        await prisma.orderItem.update({
          where: { id: existing.id },
          data: { quantity: newQty, subtotal: newQty * existing.unitPrice },
        });
      } else {
        await prisma.orderItem.create({
          data: {
            orderId: order.id,
            menuItemId: menuItem.id,
            itemName: menuItem.name,
            quantity: qty,
            unitPrice: menuItem.price,
            subtotal: qty * menuItem.price,
          },
        });
      }

      // Recalculate total
      const items = await prisma.orderItem.findMany({ where: { orderId: order.id } });
      const total = totalAfterDiscount(items, order.discountTotal);
      const updatedOrder = await prisma.order.update({
        where: { id: order.id },
        data: { total },
        include: { items: true, table: true },
      });
      return NextResponse.json({ order: updatedOrder });
    }

    // --- Remove an item from the order ---
    if (removeItemId) {
      const item = order.items.find((i) => i.id === removeItemId);
      if (!item) {
        return NextResponse.json({ error: "Order item not found" }, { status: 404 });
      }
      await prisma.orderItem.delete({ where: { id: removeItemId } });

      const items = await prisma.orderItem.findMany({ where: { orderId: order.id } });
      const total = totalAfterDiscount(items, order.discountTotal);
      const updatedOrder = await prisma.order.update({
        where: { id: order.id },
        data: { total },
        include: { items: true, table: true },
      });
      return NextResponse.json({ order: updatedOrder });
    }

    // --- Update item quantity ---
    if (updateItemQty) {
      const item = order.items.find((i) => i.id === updateItemQty.orderItemId);
      if (!item) {
        return NextResponse.json({ error: "Order item not found" }, { status: 404 });
      }
      const newQty = Math.max(1, Math.floor(updateItemQty.quantity));
      await prisma.orderItem.update({
        where: { id: item.id },
        data: { quantity: newQty, subtotal: newQty * item.unitPrice },
      });

      const items = await prisma.orderItem.findMany({ where: { orderId: order.id } });
      const total = totalAfterDiscount(items, order.discountTotal);
      const updatedOrder = await prisma.order.update({
        where: { id: order.id },
        data: { total },
        include: { items: true, table: true },
      });
      return NextResponse.json({ order: updatedOrder });
    }

    // --- Status / customer field edits ---
    const data: Record<string, unknown> = {};

    let newStatus = status;
    if (advance && !status) {
      const next = nextStatus(order.status);
      if (!next) {
        return NextResponse.json(
          { error: `Order is already ${statusLabel(order.status).toLowerCase()}` },
          { status: 400 }
        );
      }
      newStatus = next;
    }

    if (newStatus) {
      if (!ORDER_STATUSES.includes(newStatus as (typeof ORDER_STATUSES)[number])) {
        return NextResponse.json({ error: "Invalid status" }, { status: 400 });
      }
      data.status = newStatus;
    }

    if (customerName !== undefined) data.customerName = customerName;
    if (customerPhone !== undefined) data.customerPhone = customerPhone || null;
    if (customerEmail !== undefined) data.customerEmail = customerEmail || null;
    if (specialRequest !== undefined) data.specialRequest = specialRequest || null;
    if (waiterId !== undefined) {
      const waiter = await resolveWaiter(session.user.restaurantId, waiterId);
      data.waiterId = waiter?.id ?? null;
      data.servedByName = waiter?.name ?? null;
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: "No fields to update" }, { status: 400 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      let nextOrder;
      if (advance && newStatus) {
        const result = await tx.order.updateMany({
          where: {
            id: order.id,
            restaurantId: session.user.restaurantId,
            status: order.status,
          },
          data,
        });
        if (result.count !== 1) return null;
        nextOrder = await tx.order.findFirst({
          where: { id: order.id, restaurantId: session.user.restaurantId },
          include: { items: true, table: true },
        });
        if (!nextOrder) return null;
      } else {
        nextOrder = await tx.order.update({
          where: { id: order.id },
          data,
          include: { items: true, table: true },
        });
      }
      if (newStatus && isReportedOrder(newStatus) && !isReportedOrder(order.status)) {
        await awardLoyaltyPoints(tx, nextOrder);
      }
      return nextOrder;
    });

    if (!updated) {
      return NextResponse.json(
        { error: "This order was already updated. Refresh and try again." },
        { status: 409 }
      );
    }

    return NextResponse.json({ order: updated });
  } catch (error) {
    if (error instanceof InvalidWaiterError) {
      return NextResponse.json(
        { error: "Choose a valid waiter for this order." },
        { status: 400 }
      );
    }
    console.error("Update order error:", error);
    return NextResponse.json({ error: "Failed to update order" }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const session = await requireStaff();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 });
  }

  const order = await prisma.order.findFirst({
    where: {
      id,
      restaurantId: session.user.restaurantId,
    },
  });

  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  await prisma.$transaction(async (tx) => {
    if (isReportedOrder(order.status)) {
      await reverseOrderLoyaltyPoints(tx, order, "cancellation");
    }
    await tx.order.delete({ where: { id: order.id } });
  });
  return NextResponse.json({ ok: true });
}
