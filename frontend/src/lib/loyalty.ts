import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { isReportedOrder, POINTS_PER_ACCEPTED_ORDER } from "@/lib/utils";

type LoyaltyOrder = {
  id: string;
  restaurantId: string;
  orderNumber?: string;
  customerId: string | null;
  total: number;
  status: string;
};

export async function ensureRewardAccount(
  tx: Prisma.TransactionClient,
  restaurantId: string,
  customerId: string
) {
  const customer = await tx.customer.findFirst({
    where: { id: customerId, restaurantId },
    select: { id: true, phone: true },
  });
  if (!customer?.phone) return null;

  let account = await tx.rewardAccount.findFirst({
    where: { restaurantId, customerId: customer.id },
  });
  if (!account) {
    account = await tx.rewardAccount.upsert({
      where: { restaurantId_phone: { restaurantId, phone: customer.phone } },
      create: {
        id: randomUUID(),
        restaurantId,
        customerId: customer.id,
        phone: customer.phone,
      },
      update: {},
    });
  }
  if (account.customerId && account.customerId !== customer.id) {
    return null;
  } else if (!account.customerId) {
    account = await tx.rewardAccount.update({
      where: { id: account.id },
      data: { customerId: customer.id },
    });
  }

  return account;
}

export async function lockRewardAccount(tx: Prisma.TransactionClient, accountId: string) {
  await tx.$queryRaw`SELECT "id" FROM "RewardAccount" WHERE "id" = ${accountId} FOR UPDATE`;
}

/**
 * The legacy digital-menu engine stores REDEEM rows with positive points,
 * while this dashboard writes them negative. Balances must therefore be
 * computed from the transaction *type*, never from the raw sign.
 */
export function signedPoints(type: string, points: number) {
  switch (type) {
    case "EARN":
      return Math.abs(points);
    case "REDEEM":
    case "REVERSAL":
      return -Math.abs(points);
    default:
      return points;
  }
}

export async function getRewardPointBalance(tx: Prisma.TransactionClient, accountId: string) {
  const rows = await tx.rewardTransaction.findMany({
    where: { accountId },
    select: { type: true, points: true },
  });
  return rows.reduce((sum, row) => sum + signedPoints(row.type, row.points), 0);
}

/**
 * Credits the fixed acceptance bonus, exactly once per order. Runs inside the
 * same transaction that accepts the order, so an order can never be accepted
 * without its points and a retried accept can never double-award.
 */
export async function awardLoyaltyPoints(
  tx: Prisma.TransactionClient,
  order: LoyaltyOrder
) {
  if (!isReportedOrder(order.status) || !order.customerId || order.total <= 0) return;

  const refundedPayment = await tx.payment.findFirst({
    where: { orderId: order.id, status: "REFUNDED" },
    select: { id: true },
  });
  if (refundedPayment) return;

  const priorAward = await tx.rewardTransaction.findFirst({
    where: { orderId: order.id, type: "EARN" },
    select: { id: true },
  });
  if (priorAward) return;

  const account = await ensureRewardAccount(tx, order.restaurantId, order.customerId);
  if (!account?.active) return;

  await lockRewardAccount(tx, account.id);
  await tx.rewardTransaction.createMany({
    data: [{
      id: randomUUID(),
      restaurantId: order.restaurantId,
      accountId: account.id,
      orderId: order.id,
      type: "EARN",
      points: POINTS_PER_ACCEPTED_ORDER,
      label: `Accepted order #${order.orderNumber ?? order.id}`,
      idempotencyKey: `order:${order.id}`,
    }],
    skipDuplicates: true,
  });
}

export async function reverseOrderLoyaltyPoints(
  tx: Prisma.TransactionClient,
  order: LoyaltyOrder,
  reason: "refund" | "cancellation" = "refund"
) {
  if (!order.customerId) return;

  const award = await tx.rewardTransaction.findFirst({
    where: { orderId: order.id, type: "EARN" },
    select: { id: true, accountId: true, points: true, type: true },
  });
  if (!award || award.type !== "EARN") return;

  const idempotencyKey = `reversal:${order.id}`;
  const priorReversal = await tx.rewardTransaction.findUnique({
    where: { idempotencyKey },
    select: { id: true },
  });
  if (priorReversal) return;

  await lockRewardAccount(tx, award.accountId);
  const balance = await getRewardPointBalance(tx, award.accountId);
  const reversed = Math.min(Math.max(0, balance), award.points);
  await tx.rewardTransaction.createMany({
    data: [{
      id: randomUUID(),
      restaurantId: order.restaurantId,
      accountId: award.accountId,
      type: "REVERSAL",
      points: -reversed,
      label:
        reversed < award.points
          ? `${reason === "refund" ? "Refunded" : "Cancelled"} order ${order.id}; reversed available points only`
          : `${reason === "refund" ? "Refunded" : "Cancelled"} order ${order.id}`,
      idempotencyKey,
    }],
    skipDuplicates: true,
  });
}
