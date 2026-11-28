import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateOrderNumber } from "@/lib/orders";
import { PricingError, composeSpecialRequest, priceOrderRequest, quoteTotalsWithDiscount } from "@/lib/order-pricing";
import { customerOrderSchema, normalizeCustomerContact } from "@/lib/order-request";
import {
  RewardHttpError,
  applyOrderReward,
  attachOrderToLoyaltyMember,
  attachOrderToRewardsCustomer,
  validateOrderReward,
} from "@/lib/rewards-server";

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

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  try {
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

    const { restaurantSlug, tableNumber, sessionId, items, specialRequest, rewardsPhone, rewardId } = parsed.data;

    const restaurant = await prisma.restaurant.findUnique({
      where: { slug: restaurantSlug },
    });
    if (!restaurant) {
      return NextResponse.json({ error: "Restaurant not found" }, { status: 404 });
    }

    const table = await prisma.table.findUnique({
      where: {
        restaurantId_tableNumber: {
          restaurantId: restaurant.id,
          tableNumber,
        },
      },
    });
    if (!table || !table.active) {
      return NextResponse.json({ error: "Table not found or inactive" }, { status: 404 });
    }

    if (sessionId) {
      const existing = await prisma.order.findFirst({
        where: {
          restaurantId: restaurant.id,
          tableId: table.id,
          sessionId,
        },
        include: orderInclude,
        orderBy: { createdAt: "desc" },
      });
      if (existing) {
        return NextResponse.json({ order: existing, idempotent: true });
      }
    }

    const menuItems = await prisma.menuItem.findMany({
      where: {
        id: { in: items.map((item) => item.menuItemId) },
        restaurantId: restaurant.id,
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

    // Validate the reward against the priced cart BEFORE any order row exists,
    // so a blocked reward can never leave a half-discounted order behind.
    let rewardContext: Awaited<ReturnType<typeof validateOrderReward>> | null = null;
    if (rewardId) {
      const phone = rewardsPhone?.trim() || contact.phone;
      if (!phone) {
        return NextResponse.json(
          { error: "Enter the phone number registered with Café Foodizo Rewards to use this reward." },
          { status: 400 }
        );
      }
      try {
        rewardContext = await validateOrderReward({
          restaurantId: restaurant.id,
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

    // Discount comes off the subtotal first, then the 10% tax is charged on the
    // discounted amount and added to the bill.
    const quote = rewardContext
      ? quoteTotalsWithDiscount(priced.quote.subtotal, rewardContext.discount)
      : { ...priced.quote, discount: 0 };
    const orderTotal = quote.total;

    const note = composeSpecialRequest(specialRequest, priced.lines);
    let order: Awaited<ReturnType<typeof prisma.order.create>> | null = null;

    for (let attempt = 0; attempt < 5; attempt++) {
      const orderNumber = await generateOrderNumber(restaurant.id, restaurant.slug);
      try {
        order = await prisma.order.create({
          data: {
            restaurantId: restaurant.id,
            tableId: table.id,
            orderNumber,
            customerName: contact.name,
            customerPhone: contact.phone,
            customerEmail: contact.email,
            specialRequest: note,
            orderType: contact.orderType,
            sessionId: sessionId || null,
            status: "NEW",
            total: orderTotal,
            discountTotal: quote.discount ?? 0,
            rewardPoints: rewardContext ? rewardContext.reward.pointsCost : null,
            rewardName: rewardContext ? rewardContext.reward.name : null,
            customerId: rewardContext?.customerId ?? null,
            items: {
              create: priced.lines.map((line) => ({
                menuItemId: line.menuItemId,
                itemName: line.itemName,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                subtotal: line.subtotal,
                selectedOptions: line.selectedOptions,
              })),
            },
            payments: {
              create: {
                restaurantId: restaurant.id,
                amount: orderTotal,
                method: contact.paymentMethod,
                status: "PENDING",
                note: rewardContext
                  ? `Paid with ${rewardContext.reward.name} reward applied. Collected at the café.`
                  : "Selected by the customer. Payment is collected at the café.",
              },
            },
          },
          include: orderInclude,
        });
        break;
      } catch (error) {
        const isUnique =
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          (error as { code?: string }).code === "P2002";
        if (sessionId) {
          const existing = await prisma.order.findFirst({
            where: { restaurantId: restaurant.id, tableId: table.id, sessionId },
            include: orderInclude,
          });
          if (existing) {
            return NextResponse.json({ order: existing, idempotent: true });
          }
        }
        if (!isUnique || attempt === 4) throw error;
      }
    }

    if (!order) {
      return NextResponse.json({ error: "Failed to place order" }, { status: 500 });
    }

    // Deduct the points for the reward. If this fails, the order is restored
    // to its undiscounted total so the guest is never charged twice or wrongly.
    let rewardApplied: {
      id: string;
      name: string;
      pointsCost: number;
      discount: number;
    } | null = null;
    let rewardWarning: string | null = null;
    if (rewardContext) {
      try {
        const result = await applyOrderReward({
          restaurantId: restaurant.id,
          accountId: rewardContext.accountId,
          reward: rewardContext.reward,
          catalogSource: rewardContext.catalogSource,
          orderId: order.id,
          tableNumber,
        });
        if (result.redeemed) {
          rewardApplied = {
            id: rewardContext.reward.id,
            name: rewardContext.reward.name,
            pointsCost: rewardContext.reward.pointsCost,
            discount: rewardContext.discount,
          };
        }
      } catch (error) {
        console.error("Apply order reward failed:", error);
        await prisma
          .$transaction([
            prisma.order.update({
              where: { id: order.id },
              data: { total: priced.quote.total, discountTotal: 0, rewardPoints: null, rewardName: null },
            }),
            prisma.payment.updateMany({
              where: { orderId: order.id, status: "PENDING" },
              data: { amount: priced.quote.total, note: "Selected by the customer. Payment is collected at the café." },
            }),
          ])
          .catch(() => undefined);
        rewardWarning = "Your reward could not be applied, so the order was placed at the full price.";
      }
    }

    // Placement never earns. The restaurant's Accept Order action credits the
    // points, so an order that is cancelled or left unaccepted stays at zero.
    const earnPhone = rewardsPhone?.trim() || contact.phone;

    // Keep the order attributed to the member even when the guest joined with a
    // different number than the one typed at checkout.
    if (rewardContext && !rewardContext.customerId) {
      await attachOrderToRewardsCustomer({
        restaurantId: restaurant.id,
        orderId: order.id,
        accountId: rewardContext.accountId,
      });
    }

    // A guest who simply typed their registered number is still a loyalty member;
    // linking here is what makes Completed Orders / Total Spend count this order.
    if (!rewardContext) {
      await attachOrderToLoyaltyMember({
        restaurantId: restaurant.id,
        orderId: order.id,
        phone: earnPhone,
        customerName: contact.name,
      });
    }

    const finalOrder = await prisma.order.findUnique({ where: { id: order.id }, include: orderInclude });

    return NextResponse.json(
      {
        order: finalOrder ?? order,
        reward: rewardApplied,
        rewardWarning,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Place order error:", error);
    return NextResponse.json({ error: "Failed to place order" }, { status: 500 });
  }
}
