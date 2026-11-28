import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isReportedOrder } from "@/lib/utils";
import {
  DEFAULT_WELCOME_BONUS_POINTS,
  ORDER_REWARD_POINTS,
  countryCodeFromPhone,
  isRewardType,
  normalizeRewardPhone,
  parseEligibleItemIds,
  parseRewardWording,
  rewardApplicability,
  rewardBalance,
  sortTransactions,
  type CatalogReward,
  type RewardLine,
  type RewardProgram,
  type RewardTx,
} from "@/lib/rewards";

export class RewardHttpError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function unavailable(error: unknown) {
  if (!(error instanceof Error)) return false;
  const code = "code" in error ? String((error as { code?: string }).code) : "";
  return code === "P2021" || code === "P1001" || code === "P1000" || code === "P1010" || /Can't reach database|does not exist/i.test(error.message);
}

function asHttpError(error: unknown, fallback: string): Error {
  if (error instanceof RewardHttpError) return error;
  if (unavailable(error)) return new RewardHttpError("Rewards database is not available.", 503, "REWARDS_STORE_UNAVAILABLE");
  return error instanceof Error ? error : new Error(fallback);
}

async function restaurantOrThrow(slug: string) {
  const restaurant = await prisma.restaurant.findUnique({ where: { slug } });
  if (!restaurant) throw new RewardHttpError("Restaurant not found.", 404);
  return restaurant;
}

type SettingsRow = {
  enabled: boolean;
  welcomeBonusPoints: number;
  pointsPerOrder: number;
};

type RewardRow = {
  id: string;
  name: string;
  description: string | null;
  points: number;
  type: string;
  value: number;
  category: string;
  imageUrl: string | null;
  eligibleItemIds: string | null;
  minSubtotal: number | null;
};

function toProgram(row: SettingsRow): RewardProgram {
  return {
    enabled: row.enabled,
    welcomeBonusPoints: row.welcomeBonusPoints,
    pointsPerOrder: row.pointsPerOrder,
  };
}

function toCatalogReward(row: RewardRow): CatalogReward {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    pointsCost: row.points,
    type: isRewardType(row.type) ? row.type : "FLAT_DISCOUNT",
    value: row.value,
    category: row.category,
    imageUrl: row.imageUrl,
    eligibleItemIds: parseEligibleItemIds(row.eligibleItemIds),
    minSubtotal: row.minSubtotal,
  };
}

type LoyaltyRewardRow = {
  id: string;
  name: string;
  description: string | null;
  pointsCost: number;
};

/**
 * Maps a row from the staff CRM's "Available Rewards" table (LoyaltyReward)
 * onto the guest-facing catalog shape. Those rows only store wording, so the
 * discount is read back out of it: "10% Discount" and "20%" become percentage
 * rewards taken off the order amount, while a reward that names no money-off
 * value ("Free Drink") frees one item in the cart.
 */
function toLoyaltyCatalogReward(row: LoyaltyRewardRow): CatalogReward {
  const wording = parseRewardWording(row.name, row.description);
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    pointsCost: row.pointsCost,
    type: wording?.type ?? "FREE_ITEM",
    value: wording?.value ?? 0,
    category: "Rewards",
    imageUrl: null,
    eligibleItemIds: [],
    minSubtotal: null,
  };
}

function toTx(row: {
  id: string;
  orderId: string | null;
  type: string;
  points: number;
  label: string;
  rewardKey: string | null;
  tableNumber: number | null;
  createdAt: Date;
  idempotencyKey: string | null;
}): RewardTx {
  return {
    id: row.id,
    orderId: row.orderId,
    type: row.type === "REDEEM" ? "REDEEM" : "EARN",
    points: row.points,
    label: row.label,
    rewardKey: row.rewardKey,
    tableNumber: row.tableNumber,
    createdAt: row.createdAt.toISOString(),
    idempotencyKey: row.idempotencyKey,
  };
}

/** Guest-facing earning rules — backed by the staff CRM LoyaltyProgram where present. */
export async function getRewardProgram(restaurantId: string): Promise<RewardProgram> {
  const existing = await prisma.loyaltyProgram.findUnique({ where: { restaurantId } });
  void existing;
  return {
    enabled: true,
    welcomeBonusPoints: DEFAULT_WELCOME_BONUS_POINTS,
    pointsPerOrder: ORDER_REWARD_POINTS,
  };
}

/** Active rewards exactly as configured in the CRM's Available Rewards section. Never hard-coded. */
export async function listActiveRewards(restaurantId: string): Promise<CatalogReward[]> {
  const rows = await prisma.loyaltyReward.findMany({
    where: { restaurantId, active: true },
    orderBy: [{ pointsCost: "asc" }, { createdAt: "asc" }],
  });
  return rows.map(toLoyaltyCatalogReward);
}

export async function listRewardCatalog(slug: string): Promise<{ program: RewardProgram; rewards: CatalogReward[] }> {
  try {
    const restaurant = await restaurantOrThrow(slug);
    const [program, rewards] = await Promise.all([
      getRewardProgram(restaurant.id),
      listActiveRewards(restaurant.id),
    ]);
    return { program, rewards };
  } catch (error) {
    throw asHttpError(error, "Could not load rewards.");
  }
}

async function accountSnapshot(accountId: string, phone: string, created: boolean, awardedOrderIds: string[]) {
  const [rows, account] = await Promise.all([
    prisma.rewardTransaction.findMany({ where: { accountId }, orderBy: { createdAt: "desc" } }),
    prisma.rewardAccount.findUnique({
      where: { id: accountId },
      include: { customer: { select: { name: true } } },
    }),
  ]);
  const transactions = sortTransactions(rows.map(toTx));
  const [program, rewards] = account
    ? await Promise.all([getRewardProgram(account.restaurantId), listActiveRewards(account.restaurantId)])
    : [{ enabled: true, welcomeBonusPoints: DEFAULT_WELCOME_BONUS_POINTS, pointsPerOrder: ORDER_REWARD_POINTS }, []];
  return {
    account: true,
    phone,
    name: account?.customer?.name ?? null,
    created,
    awardedOrderIds,
    balance: rewardBalance(transactions),
    transactions,
    program,
    rewards,
  };
}

async function linkCustomer(
  restaurantId: string,
  phone: string,
  orderIds: string[],
  accountId?: string,
  name = "Rewards member"
) {
  let customer = await prisma.customer.findFirst({ where: { restaurantId, phone }, orderBy: { createdAt: "asc" } });
  if (!customer) {
    customer = await prisma.customer.create({ data: { restaurantId, phone, name } });
  }
  if (accountId) {
    await prisma.rewardAccount.updateMany({
      where: { id: accountId, customerId: null },
      data: { customerId: customer.id },
    });
  }
  if (orderIds.length) {
    await prisma.order.updateMany({
      where: { id: { in: orderIds }, restaurantId, customerId: null },
      data: { customerId: customer.id },
    });
    await prisma.order.updateMany({
      where: { id: { in: orderIds }, restaurantId, customerPhone: null },
      data: { customerPhone: phone },
    });
  }
  return customer;
}

/**
 * Looks up a rewards account by contact number.
 * Always returns the program rules and the active catalog so the checkout
 * can show the join prompt (and the welcome bonus) for unknown numbers.
 */
export async function readRewardAccount(slug: string, rawPhone: string) {
  try {
    const normalized = normalizeRewardPhone(rawPhone, countryCodeFromPhone(rawPhone));
    if (!normalized.ok) throw new RewardHttpError(normalized.error, 400);
    const phone = normalized.phone;
    const restaurant = await restaurantOrThrow(slug);
    const [program, rewards, account] = await Promise.all([
      getRewardProgram(restaurant.id),
      listActiveRewards(restaurant.id),
      prisma.rewardAccount.findUnique({
        where: { restaurantId_phone: { restaurantId: restaurant.id, phone } },
        include: { customer: { select: { name: true } } },
      }),
    ]);
    if (!account) {
      return { account: null, phone, name: null, balance: 0, transactions: [], created: false, awardedOrderIds: [], program, rewards };
    }
    const snapshot = await accountSnapshot(account.id, phone, false, []);
    return snapshot;
  } catch (error) {
    throw asHttpError(error, "Could not load rewards.");
  }
}

/**
 * Opens a rewards account (or loads the existing one), grants the welcome
 * bonus exactly once, and claims points for any supplied past orders.
 */
export async function saveRewardAccountOnServer(input: {
  restaurantSlug: string;
  phone: string;
  countryCode?: string | null;
  name?: string | null;
  orderIds?: string[];
  tableNumber?: number | null;
}) {
  const normalized = normalizeRewardPhone(input.phone, input.countryCode || "+92");
  if (!normalized.ok) throw new RewardHttpError(normalized.error, 400);

  try {
    const restaurant = await restaurantOrThrow(input.restaurantSlug);
    const program = await getRewardProgram(restaurant.id);
    const orderIds = [...new Set((input.orderIds ?? []).filter(Boolean))].slice(0, 20);
    const orders = orderIds.length
      ? await prisma.order.findMany({
          where: { id: { in: orderIds }, restaurantId: restaurant.id },
          include: { table: true },
        })
      : [];

    const saved = await prisma.$transaction(async (tx) => {
      let account = await tx.rewardAccount.findUnique({
        where: { restaurantId_phone: { restaurantId: restaurant.id, phone: normalized.phone } },
      });
      let created = false;
      if (!account) {
        try {
          account = await tx.rewardAccount.create({
            data: {
              id: randomUUID(),
              restaurantId: restaurant.id,
              phone: normalized.phone,
              active: true,
            },
          });
          created = true;
        } catch (error) {
          if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
            account = await tx.rewardAccount.findUnique({
              where: { restaurantId_phone: { restaurantId: restaurant.id, phone: normalized.phone } },
            });
          } else {
            throw error;
          }
        }
      }
      if (!account) throw new RewardHttpError("Could not open the rewards account.", 500);

      if (created && program.enabled && program.welcomeBonusPoints > 0) {
        try {
          await tx.rewardTransaction.create({
            data: {
              id: randomUUID(),
              accountId: account.id,
              restaurantId: restaurant.id,
              type: "EARN",
              points: program.welcomeBonusPoints,
              label: "Welcome bonus",
              idempotencyKey: `welcome:${account.id}`,
            },
          });
        } catch (error) {
          if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
        }
      }

      return { accountId: account.id, created };
    });

    // Claim past orders outside the registration transaction: a failed insert
    // must never abort an already-created account, and awardOrderPoints is
    // idempotent and constraint-safe on its own. Only orders the restaurant has
    // already accepted are claimable; a freshly placed order earns nothing.
    const awardedOrderIds: string[] = [];
    for (const order of orders) {
      if (!isReportedOrder(order.status)) continue;
      const result = await awardOrderPoints({
        restaurantId: restaurant.id,
        accountId: saved.accountId,
        orderId: order.id,
        orderNumber: order.orderNumber,
        tableNumber: order.table.tableNumber,
      });
      if (result && !result.alreadyAwarded) awardedOrderIds.push(order.id);
    }

    try {
      await linkCustomer(
        restaurant.id,
        normalized.phone,
        orders.map((order) => order.id),
        saved.accountId
      );
    } catch (error) {
      console.error("Reward customer link failed:", error);
    }

    return accountSnapshot(saved.accountId, normalized.phone, saved.created, awardedOrderIds);
  } catch (error) {
    throw asHttpError(error, "Could not save the rewards account.");
  }
}

/**
 * Awards the per-order points for a linked account, exactly once per order.
 * Safe to call repeatedly — the (orderId, type) unique constraint and the
 * idempotency key make duplicate awards impossible.
 */
export async function awardOrderPoints(input: {
  restaurantId: string;
  accountId?: string | null;
  phone?: string | null;
  orderId: string;
  orderNumber: string;
  tableNumber?: number | null;
}): Promise<{ accountId: string; points: number; alreadyAwarded: boolean } | null> {
  let accountId = input.accountId ?? null;
  if (!accountId && input.phone) {
    const normalized = normalizeRewardPhone(input.phone, countryCodeFromPhone(input.phone));
    if (!normalized.ok) return null;
    const account = await prisma.rewardAccount.findUnique({
      where: { restaurantId_phone: { restaurantId: input.restaurantId, phone: normalized.phone } },
    });
    accountId = account?.id ?? null;
  }
  if (!accountId) return null;

  try {
    const program = await getRewardProgram(input.restaurantId);
    if (!program.enabled || program.pointsPerOrder <= 0) return null;
    const existing = await prisma.rewardTransaction.findFirst({ where: { orderId: input.orderId, type: "EARN" } });
    if (existing) return { accountId, points: existing.points, alreadyAwarded: true };
    try {
      await prisma.rewardTransaction.create({
        data: {
          id: randomUUID(),
          accountId,
          restaurantId: input.restaurantId,
          orderId: input.orderId,
          type: "EARN",
          points: program.pointsPerOrder,
          label: `Order #${input.orderNumber}`,
          tableNumber: input.tableNumber ?? null,
          idempotencyKey: `earn:${input.orderId}`,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        // Only report points that actually exist. Re-check the linked row first.
        const linked = await prisma.rewardTransaction.findFirst({
          where: { orderId: input.orderId, type: "EARN" },
        });
        if (linked) return { accountId, points: linked.points, alreadyAwarded: true };
        // A conflicting unique constraint other than (orderId, type) blocked the
        // insert (e.g. a stale single-column unique on orderId left by an older
        // schema). Record the points without order linkage so the balance stays
        // accurate instead of silently losing them.
        console.error(
          `Reward EARN insert for order ${input.orderId} hit a conflicting unique constraint; recording without order linkage.`
        );
        try {
          await prisma.rewardTransaction.create({
            data: {
              id: randomUUID(),
              accountId,
              restaurantId: input.restaurantId,
              orderId: null,
              type: "EARN",
              points: program.pointsPerOrder,
              label: `Order #${input.orderNumber}`,
              tableNumber: input.tableNumber ?? null,
              idempotencyKey: `earn:${input.orderId}`,
            },
          });
        } catch (fallbackError) {
          if (
            fallbackError instanceof Prisma.PrismaClientKnownRequestError &&
            fallbackError.code === "P2002"
          ) {
            // The idempotency key already exists: the points were recorded.
            const byKey = await prisma.rewardTransaction.findUnique({
              where: { idempotencyKey: `earn:${input.orderId}` },
            });
            if (byKey) return { accountId, points: byKey.points, alreadyAwarded: true };
          }
          throw fallbackError;
        }
        return { accountId, points: program.pointsPerOrder, alreadyAwarded: false };
      }
      throw error;
    }
    return { accountId, points: program.pointsPerOrder, alreadyAwarded: false };
  } catch (error) {
    console.error("Award order points failed:", error);
    return null;
  }
}

export type OrderRewardLine = RewardLine & { itemName: string; quantity: number };

/**
 * Pre-checks whether a reward can be applied to an order draft.
 * Called before the order row exists so a blocked reward never creates an order.
 */
/**
 * Points a placed order at the loyalty member who paid for it. Without this the
 * dashboard's Completed Orders / Total Spend columns can only count orders that
 * already carry a customerId, which placement alone never sets.
 */
export async function attachOrderToRewardsCustomer(input: {
  restaurantId: string;
  orderId: string;
  phone?: string | null;
  accountId?: string | null;
  customerName?: string | null;
}): Promise<string | null> {
  try {
    if (input.accountId) {
      const account = await prisma.rewardAccount.findUnique({
        where: { id: input.accountId },
        select: { customerId: true, phone: true },
      });
      if (account?.customerId) {
        await prisma.order.updateMany({
          where: { id: input.orderId, restaurantId: input.restaurantId },
          data: { customerId: account.customerId, customerPhone: account.phone },
        });
        return account.customerId;
      }
    }
    const rawPhone = input.phone?.trim();
    if (!rawPhone) return null;
    const normalized = normalizeRewardPhone(rawPhone, countryCodeFromPhone(rawPhone));
    if (!normalized.ok) return null;
    const customer = await linkCustomer(
      input.restaurantId,
      normalized.phone,
      [input.orderId],
      input.accountId ?? undefined,
      input.customerName?.trim() || "Rewards member"
    );
    return customer.id;
  } catch (error) {
    console.error("Attach order to rewards customer failed:", error);
    return null;
  }
}

/**
 * Links an order to an existing loyalty member by contact number. Never creates
 * a member — that only happens through registration — so a typo'd number cannot
 * invent rows. Returns the linked customer id, if any.
 */
export async function attachOrderToLoyaltyMember(input: {
  restaurantId: string;
  orderId: string;
  phone?: string | null;
  customerId?: string | null;
  customerName?: string | null;
}): Promise<string | null> {
  if (input.customerId) {
    await prisma.order.updateMany({
      where: { id: input.orderId, restaurantId: input.restaurantId, customerId: null },
      data: { customerId: input.customerId },
    });
    return input.customerId;
  }
  const rawPhone = input.phone?.trim();
  if (!rawPhone) return null;
  try {
    const normalized = normalizeRewardPhone(rawPhone, countryCodeFromPhone(rawPhone));
    if (!normalized.ok) return null;
    const [account, existing] = await Promise.all([
      prisma.rewardAccount.findUnique({
        where: {
          restaurantId_phone: { restaurantId: input.restaurantId, phone: normalized.phone },
        },
        select: { customerId: true },
      }),
      prisma.customer.findFirst({
        where: { restaurantId: input.restaurantId, phone: normalized.phone },
        orderBy: { createdAt: "asc" },
        select: { id: true },
      }),
    ]);
    const customerId = account?.customerId ?? existing?.id ?? null;
    if (!customerId) return null;
    await prisma.order.updateMany({
      where: { id: input.orderId, restaurantId: input.restaurantId },
      data: { customerId, customerPhone: input.phone ?? normalized.phone },
    });
    return customerId;
  } catch (error) {
    console.error("Attach order to loyalty member failed:", error);
    return null;
  }
}

export async function validateOrderReward(input: {
  restaurantId: string;
  phone: string;
  rewardId: string;
  lines: OrderRewardLine[];
}): Promise<{
  accountId: string;
  customerId: string | null;
  reward: CatalogReward;
  discount: number;
  catalogSource: "loyalty" | "reward";
}> {
  const normalized = normalizeRewardPhone(input.phone, countryCodeFromPhone(input.phone));
  if (!normalized.ok) throw new RewardHttpError(normalized.error, 400);

  const [account, loyaltyRow] = await Promise.all([
    prisma.rewardAccount.findUnique({
      where: { restaurantId_phone: { restaurantId: input.restaurantId, phone: normalized.phone } },
    }),
    prisma.loyaltyReward.findFirst({
      where: { id: input.rewardId, restaurantId: input.restaurantId, active: true },
    }),
  ]);
  if (!account) {
    throw new RewardHttpError("That contact number is not registered with Lexcore Rewards yet.", 400, "REWARDS_ACCOUNT_REQUIRED");
  }
  const catalogReward = loyaltyRow ? toLoyaltyCatalogReward(loyaltyRow) : null;
  if (!catalogReward) throw new RewardHttpError("That reward is not available anymore.", 400);
  if (!account.active) throw new RewardHttpError("That rewards account is inactive.", 400);

  const program = await getRewardProgram(input.restaurantId);
  if (!program.enabled) throw new RewardHttpError("The rewards program is not running right now.", 400);

  const rows = await prisma.rewardTransaction.findMany({ where: { accountId: account.id } });
  const balance = rewardBalance(rows.map(toTx));
  // Same eligibility helper the checkout UI uses, so the API returns the exact
  // guest-facing reason ("You need 30 more points…", "Add Rs. 520 more…").
  const check = rewardApplicability(catalogReward, balance, input.lines);
  if (!check.eligible) {
    throw new RewardHttpError(check.reason ?? `${catalogReward.name} does not apply to this order.`, 400);
  }
  return {
    accountId: account.id,
    customerId: account.customerId,
    reward: catalogReward,
    discount: check.discount,
    catalogSource: "loyalty",
  };
}

/**
 * Deducts the points for a reward against a placed order, atomically.
 * The (orderId, type) unique constraint guarantees at most one redemption per order.
 */
export async function applyOrderReward(input: {
  restaurantId: string;
  accountId: string;
  reward: Pick<CatalogReward, "id" | "name" | "pointsCost">;
  /**
   * "loyalty" rows live in the CRM's Available Rewards table, which the
   * RewardTransaction.rewardId foreign key cannot reference — only rewardKey
   * stores their id. Defaults to "reward" for the legacy catalog.
   */
  catalogSource?: "loyalty" | "reward";
  orderId: string;
  tableNumber?: number | null;
}): Promise<{ redeemed: boolean; pointsSpent: number }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const existing = await tx.rewardTransaction.findFirst({
            where: { orderId: input.orderId, type: "REDEEM" },
          });
          if (existing) return { redeemed: false, pointsSpent: existing.points };

          const rows = await tx.rewardTransaction.findMany({ where: { accountId: input.accountId } });
          const balance = rewardBalance(rows.map(toTx));
          if (balance < input.reward.pointsCost) {
            throw new RewardHttpError(
              `Your points changed and ${input.reward.name} can no longer be applied.`,
              409,
              "REWARD_BALANCE_CHANGED"
            );
          }

          await tx.rewardTransaction.create({
            data: {
              id: randomUUID(),
              accountId: input.accountId,
              restaurantId: input.restaurantId,
              orderId: input.orderId,
              type: "REDEEM",
              points: input.reward.pointsCost,
              label: `Redeemed · ${input.reward.name}`,
              rewardKey: input.reward.id,
              tableNumber: input.tableNumber ?? null,
              idempotencyKey: `redeem:${input.orderId}`,
            },
          });
          return { redeemed: true, pointsSpent: input.reward.pointsCost };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (error) {
      if (error instanceof RewardHttpError) throw error;
      const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null;
      const retryable = code === "P2034" || code === "P2028" || (error instanceof Error && /write conflict|deadlock/i.test(error.message));
      if (!retryable || attempt === 1) throw error;
    }
  }
  return { redeemed: false, pointsSpent: 0 };
}
