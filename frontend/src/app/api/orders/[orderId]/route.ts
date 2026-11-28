import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isCustomerEditable } from "@/lib/utils";
import { PricingError, composeSpecialRequest, priceOrderRequest, quoteTotalsWithDiscount } from "@/lib/order-pricing";
import { customerOrderSchema, normalizeCustomerContact } from "@/lib/order-request";
import {
  RewardHttpError,
  applyOrderReward,
  attachOrderToLoyaltyMember,
  attachOrderToRewardsCustomer,
  validateOrderReward,
} from "@/lib/rewards-server";

type RouteContext = { params: Promise<{ orderId: string }> };

const orderInclude = {
  items: {
    include: {
      menuItem: { select: { imageUrl: true } },
    },
  },
  table: true,
  payments: { orderBy: { createdAt: "desc" as const }, take: 1 },
  restaurant: { select: { name: true, slug: true } },
};

export async function GET(_request: Request, { params }: RouteContext) {
  try {
    const { orderId } = await params;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: orderInclude,
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    // Loading an order never earns. Points are credited by the restaurant's
    // Accept Order action; this only attributes an already-served order to the
    // member whose phone placed it so their history stays complete.
    if (
      (order.status === "COMPLETED" || order.status === "REPORTED") &&
      !order.customerId &&
      order.customerPhone
    ) {
      const linked = await attachOrderToLoyaltyMember({
        restaurantId: order.restaurantId,
        orderId: order.id,
        phone: order.customerPhone,
      });
      if (linked) {
        return NextResponse.json({
          order: { ...order, customerId: linked },
        });
      }
    }

    return NextResponse.json({ order });
  } catch (error) {
    console.error("Fetch order error:", error);
    return NextResponse.json({ error: "Failed to fetch order" }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: RouteContext) {
  try {
    const { orderId } = await params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const parsed = customerOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid order data", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const contact = normalizeCustomerContact(parsed.data);
    if ("error" in contact) {
      return NextResponse.json({ error: contact.error }, { status: 400 });
    }

    const { restaurantSlug, tableNumber, items, specialRequest, rewardsPhone, rewardId } = parsed.data;

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { restaurant: true, table: true, payments: true },
    });

    if (!order) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    if (!isCustomerEditable(order.status)) {
      return NextResponse.json({ error: "This order can no longer be edited" }, { status: 400 });
    }

    if (order.restaurant.slug !== restaurantSlug) {
      return NextResponse.json({ error: "Order does not belong to this restaurant" }, { status: 400 });
    }

    const table = await prisma.table.findUnique({
      where: {
        restaurantId_tableNumber: {
          restaurantId: order.restaurantId,
          tableNumber,
        },
      },
    });

    if (!table || !table.active) {
      return NextResponse.json({ error: "Table not found or inactive" }, { status: 404 });
    }

    const menuItems = await prisma.menuItem.findMany({
      where: {
        id: { in: items.map((item) => item.menuItemId) },
        restaurantId: order.restaurantId,
        available: true,
      },
    });

    let priced;
    try {
      priced = priceOrderRequest(menuItems, items);
    } catch (error) {
      if (error instanceof PricingError) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      throw error;
    }

    const note = composeSpecialRequest(specialRequest, priced.lines);
    const pendingPayment = order.payments.find((payment) => payment.status === "PENDING");

    // Re-price the reward against the edited cart, exactly as placement does.
    let rewardContext: Awaited<ReturnType<typeof validateOrderReward>> | null = null;
    if (rewardId) {
      const phone = rewardsPhone?.trim() || contact.phone || order.customerPhone;
      if (!phone) {
        return NextResponse.json(
          { error: "Enter the phone number registered with Café Foodizo Rewards to use this reward." },
          { status: 400 }
        );
      }
      try {
        rewardContext = await validateOrderReward({
          restaurantId: order.restaurantId,
          phone,
          rewardId,
          lines: priced.lines.map((line) => ({
            menuItemId: line.menuItemId,
            itemName: line.itemName,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            subtotal: line.subtotal,
          })),
        });
      } catch (error) {
        if (error instanceof RewardHttpError) {
          return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
        }
        throw error;
      }
    }
    const quote = rewardContext
      ? quoteTotalsWithDiscount(priced.quote.subtotal, rewardContext.discount)
      : { ...priced.quote, discount: 0 };

    const updatedOrder = await prisma.$transaction(
      async (tx) => {
      // Edit mode hides the reward picker, so a PATCH without rewardId means
      // the guest removed the reward: return the spent points instead of
      // leaving the REDEEM row deducted against a now full-price order.
      if (order.rewardPoints && !rewardContext) {
        await tx.rewardTransaction.deleteMany({
          where: { orderId: order.id, type: "REDEEM" },
        });
      }

      await tx.orderItem.deleteMany({ where: { orderId: order.id } });
      await tx.orderItem.createMany({
        data: priced.lines.map((line) => ({
          orderId: order.id,
          menuItemId: line.menuItemId,
          itemName: line.itemName,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          subtotal: line.subtotal,
          selectedOptions: line.selectedOptions,
        })),
      });

      if (pendingPayment) {
        await tx.payment.update({
          where: { id: pendingPayment.id },
          data: {
            amount: quote.total,
            method: contact.paymentMethod,
            status: "PENDING",
          },
        });
      } else {
        await tx.payment.create({
          data: {
            restaurantId: order.restaurantId,
            orderId: order.id,
            amount: quote.total,
            method: contact.paymentMethod,
            status: "PENDING",
            note: "Selected by the customer. Payment is collected at the café.",
          },
        });
      }

      return tx.order.update({
        where: { id: order.id },
        data: {
          tableId: table.id,
          customerName: contact.name,
          customerPhone: contact.phone,
          customerEmail: contact.email,
          specialRequest: note,
          orderType: contact.orderType,
          total: quote.total,
          discountTotal: quote.discount ?? 0,
          rewardPoints: rewardContext ? rewardContext.reward.pointsCost : null,
          rewardName: rewardContext ? rewardContext.reward.name : null,
          customerId: rewardContext?.customerId ?? order.customerId,
        },
        include: orderInclude,
      });
      },
      // Neon round-trips under serverless cold starts can exceed the 5s default.
      { timeout: 30000 }
    );

    if (rewardContext) {
      try {
        await applyOrderReward({
          restaurantId: order.restaurantId,
          accountId: rewardContext.accountId,
          reward: rewardContext.reward,
          catalogSource: rewardContext.catalogSource,
          orderId: order.id,
          tableNumber,
        });
        if (!rewardContext.customerId) {
          await attachOrderToRewardsCustomer({
            restaurantId: order.restaurantId,
            orderId: order.id,
            accountId: rewardContext.accountId,
          });
        }
      } catch (error) {
        // The cart is already re-priced; never leave the discount charged without the points spent.
        console.error("Apply order reward on edit failed:", error);
        await prisma
          .$transaction([
            prisma.order.update({
              where: { id: order.id },
              data: {
                total: priced.quote.total,
                discountTotal: 0,
                rewardPoints: null,
                rewardName: null,
              },
            }),
            prisma.payment.updateMany({
              where: { orderId: order.id, status: "PENDING" },
              data: { amount: priced.quote.total },
            }),
          ])
          .catch(() => undefined);
        return NextResponse.json(
          {
            order: await prisma.order.findUnique({ where: { id: order.id }, include: orderInclude }),
            rewardWarning:
              "Your reward could not be applied, so the order was updated at the full price.",
          },
          { status: 200 }
        );
      }
    }

    if (!rewardContext) {
      await attachOrderToLoyaltyMember({
        restaurantId: order.restaurantId,
        orderId: order.id,
        phone: contact.phone,
      });
    }

    return NextResponse.json({ order: updatedOrder });
  } catch (error) {
    console.error("Update order error:", error);
    return NextResponse.json({ error: "Failed to update order" }, { status: 500 });
  }
}
