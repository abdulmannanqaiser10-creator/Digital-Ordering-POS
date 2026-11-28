import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getRewardPointBalance, ensureRewardAccount, lockRewardAccount, signedPoints } from "@/lib/loyalty";
import { requireAdmin, requireStaff } from "@/lib/session";

const programSchema = z.object({
  action: z.literal("program"),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500),
  pointsPerCurrency: z.number().int().min(0).max(1000),
  silverTierPoints: z.number().int().min(1).max(1_000_000),
  goldTierPoints: z.number().int().min(2).max(1_000_000),
  redemptionDescription: z.string().trim().min(1).max(500),
});

const requestSchema = z.discriminatedUnion("action", [
  programSchema,
  z.object({
    action: z.literal("reward"),
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(300).optional(),
    pointsCost: z.number().int().min(1).max(1_000_000),
  }),
  z.object({
    action: z.literal("reward-update"),
    id: z.string().min(1),
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(300).optional(),
    pointsCost: z.number().int().min(1).max(1_000_000),
    active: z.boolean(),
  }),
  z.object({
    action: z.literal("reward-delete"),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal("transaction-delete"),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal("member-delete"),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal("offer"),
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
  }),
  z.object({
    action: z.literal("offer-update"),
    id: z.string().min(1),
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
    active: z.boolean(),
  }),
  z.object({
    action: z.literal("offer-delete"),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal("adjust"),
    customerId: z.string().min(1),
    points: z.number().int().min(-1_000_000).max(1_000_000).refine((value) => value !== 0),
    reason: z.string().trim().min(3).max(300),
  }),
  z.object({
    action: z.literal("redeem"),
    customerId: z.string().min(1),
    rewardId: z.string().min(1),
    idempotencyKey: z.string().uuid(),
  }),
]);

const DEFAULT_PROGRAM = {
  name: "Cafe Foodizo Rewards",
  description: "Earn 10 points when the restaurant accepts your order.",
  pointsPerCurrency: 1,
  silverTierPoints: 1000,
  goldTierPoints: 5000,
  redemptionDescription: "Rewards are redeemed using the points shown on each reward.",
};

class InsufficientPointsError extends Error {}
class CustomerNeedsPhoneError extends Error {}

/** A bill closed straight into Reports counts as a finished sale, same as one completed in the kitchen. */
const SERVED_STATUSES = ["COMPLETED", "REPORTED"];

function tierFor(points: number, silver: number, gold: number) {
  if (points >= gold) return "Gold";
  if (points >= silver) return "Silver";
  return "Bronze";
}

async function hasAdminAccess(restaurantId: string) {
  const admin = await requireAdmin();
  return admin?.user.restaurantId === restaurantId;
}

async function balancesFor(accountIds: string[]) {
  if (!accountIds.length) return new Map<string, number>();
  const rows = await prisma.rewardTransaction.groupBy({
    by: ["accountId", "type"],
    where: { accountId: { in: accountIds } },
    _sum: { points: true },
  });
  const balances = new Map<string, number>();
  for (const row of rows) {
    const delta = signedPoints(row.type, row._sum.points ?? 0);
    balances.set(row.accountId, (balances.get(row.accountId) ?? 0) + delta);
  }
  return balances;
}

function customerMatches(
  customer: { name: string; email: string | null; phone: string | null },
  query: string
) {
  const needle = query.toLocaleLowerCase();
  return [customer.name, customer.email, customer.phone].some((value) =>
    value?.toLocaleLowerCase().includes(needle)
  );
}

export async function GET(request: Request) {
  const session = await requireStaff();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const restaurantId = session.user.restaurantId;
  const url = new URL(request.url);
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const pageSize = Math.min(50, Math.max(1, Number(url.searchParams.get("limit")) || 20));
  const query = (url.searchParams.get("q") ?? "").trim();
  const tierFilter = (url.searchParams.get("tier") ?? "").toLowerCase();
  const status = url.searchParams.get("status") ?? "all";
  const topRange = url.searchParams.get("topRange") ?? "all";

  try {
    if (url.searchParams.get("catalog") === "1") {
      const rewards = await prisma.loyaltyReward.findMany({
        where: { restaurantId, active: true },
        select: { id: true, name: true, description: true, pointsCost: true },
        orderBy: [{ pointsCost: "asc" }, { name: "asc" }],
      });
      return NextResponse.json({ rewards });
    }

    const memberId = url.searchParams.get("memberId");
    if (memberId) {
      const account = await prisma.rewardAccount.findFirst({
        where: {
          restaurantId,
          OR: [{ id: memberId }, { customerId: memberId }],
        },
        include: {
          customer: { select: { id: true, name: true, phone: true, email: true, createdAt: true } },
          transactions: {
            include: { staff: { select: { name: true } } },
            orderBy: { createdAt: "desc" },
            take: 100,
          },
        },
      });
      if (!account?.customer) {
        return NextResponse.json({ error: "Loyalty member not found." }, { status: 404 });
      }

      const [program, balance, orders, orderStats] = await Promise.all([
        prisma.loyaltyProgram.findUnique({ where: { restaurantId } }),
        getRewardPointBalance(prisma, account.id),
        prisma.order.findMany({
          where: { restaurantId, customerId: account.customer.id, status: { in: SERVED_STATUSES } },
          select: {
            id: true,
            orderNumber: true,
            total: true,
            discountTotal: true,
            rewardPoints: true,
            rewardName: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 30,
        }),
        prisma.order.aggregate({
          where: { restaurantId, customerId: account.customer.id, status: { in: SERVED_STATUSES } },
          _count: { _all: true },
          _sum: { total: true },
        }),
      ]);
      const redemptions = account.transactions
        .filter((transaction) => transaction.type === "REDEEM")
        .map((transaction) => ({
          id: transaction.id,
          rewardName: transaction.label,
          pointsUsed: Math.abs(transaction.points),
          status: "REDEEMED",
          createdAt: transaction.createdAt,
        }));

      return NextResponse.json({
        member: {
          id: account.id,
          customerId: account.customer.id,
          name: account.customer.name,
          phone: account.customer.phone,
          email: account.customer.email,
          pointsBalance: balance,
          tier: tierFor(
            balance,
            program?.silverTierPoints ?? DEFAULT_PROGRAM.silverTierPoints,
            program?.goldTierPoints ?? DEFAULT_PROGRAM.goldTierPoints
          ),
          active: account.active,
          joinedAt: account.createdAt,
          completedOrders: orderStats._count._all,
          totalSpent: orderStats._sum.total ?? 0,
          transactions: account.transactions.map((transaction) => ({
            id: transaction.id,
            kind: transaction.type,
            points: transaction.points,
            reason: transaction.label,
            createdAt: transaction.createdAt,
            staffName: transaction.staff?.name ?? null,
          })),
          redemptions,
          orders,
        },
      });
    }

    if (url.searchParams.get("customerOptions") === "1") {
      const membersOnly = url.searchParams.get("membersOnly") === "1";
      const customers = await prisma.customer.findMany({
        where: {
          restaurantId,
          ...(membersOnly ? { loyaltyAccounts: { some: { active: true } } } : {}),
          ...(query
            ? {
                OR: [
                  { name: { contains: query, mode: "insensitive" } },
                  { email: { contains: query, mode: "insensitive" } },
                  { phone: { contains: query } },
                ],
              }
            : {}),
        },
        select: { id: true, name: true, phone: true, email: true },
        orderBy: { name: "asc" },
        take: 50,
      });
      return NextResponse.json({ customers });
    }

    const isExport = url.searchParams.get("export") === "1";
    const [program, accounts, rewards, offers, redemptionTransactions, redemptionStatRows] = await Promise.all([
      prisma.loyaltyProgram.findUnique({ where: { restaurantId } }),
      prisma.rewardAccount.findMany({
        where: { restaurantId, customerId: { not: null } },
        include: { customer: { select: { id: true, name: true, phone: true, email: true, createdAt: true } } },
        orderBy: { createdAt: "desc" },
      }),
      prisma.loyaltyReward.findMany({
        where: { restaurantId },
        orderBy: [{ active: "desc" }, { pointsCost: "asc" }],
      }),
      prisma.loyaltyOffer.findMany({
        where: { restaurantId },
        orderBy: { createdAt: "desc" },
      }),
      prisma.rewardTransaction.findMany({
        where: { restaurantId, type: "REDEEM" },
        include: {
          account: {
            include: { customer: { select: { id: true, name: true, phone: true, email: true } } },
          },
        },
        orderBy: { createdAt: "desc" },
        take: isExport ? undefined : 100,
      }),
      prisma.rewardTransaction.findMany({
        where: { restaurantId, type: "REDEEM" },
        select: { points: true },
      }),
    ]);
    // Legacy menu-app REDEEM rows store positive points; dashboard rows are negative.
    const totalRedemptions = redemptionStatRows.length;
    const pointsRedeemed = redemptionStatRows.reduce((sum, row) => sum + Math.abs(row.points), 0);
    const linkedAccounts = accounts.filter((account) => account.customer);
    const balanceByAccount = await balancesFor(linkedAccounts.map((account) => account.id));
    const accountRows = linkedAccounts.map((account) => ({
      account,
      customer: account.customer!,
      pointsBalance: balanceByAccount.get(account.id) ?? 0,
    }));
    const silver = program?.silverTierPoints ?? DEFAULT_PROGRAM.silverTierPoints;
    const gold = program?.goldTierPoints ?? DEFAULT_PROGRAM.goldTierPoints;
    const activeAccounts = accountRows.filter(({ account }) => account.active);
    const filteredAccounts = accountRows.filter(({ account, customer, pointsBalance }) => {
      if (status === "active" && !account.active) return false;
      if (status === "inactive" && account.active) return false;
      if (tierFilter && tierFor(pointsBalance, silver, gold).toLowerCase() !== tierFilter) return false;
      return !query || customerMatches(customer, query);
    });
    const pageAccounts = filteredAccounts.slice((page - 1) * pageSize, page * pageSize);
    const customerIds = [...new Set(accountRows.map(({ customer }) => customer.id))];
    const spendingRows = customerIds.length
      ? await prisma.order.groupBy({
          by: ["customerId"],
          where: { restaurantId, status: { in: SERVED_STATUSES }, customerId: { in: customerIds } },
          _count: { _all: true },
          _sum: { total: true },
        })
      : [];
    const spendingByCustomer = new Map(
      spendingRows.flatMap((row) =>
        row.customerId
          ? [[row.customerId, { completedOrders: row._count._all, totalSpent: row._sum.total ?? 0 }] as const]
          : []
      )
    );
    const programValue = program ?? DEFAULT_PROGRAM;

    const memberDto = ({ account, customer, pointsBalance }: (typeof accountRows)[number]) => ({
      id: account.id,
      customerId: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      pointsBalance,
      tier: tierFor(pointsBalance, silver, gold),
      active: account.active,
      joinedAt: account.createdAt,
      customerCreatedAt: customer.createdAt,
      completedOrders: spendingByCustomer.get(customer.id)?.completedOrders ?? 0,
      totalSpent: spendingByCustomer.get(customer.id)?.totalSpent ?? 0,
    });
    const members = pageAccounts.map(memberDto);

    let topRanks: { accountId: string; rankingPoints: number }[];
    if (topRange === "7d" || topRange === "month") {
      const since =
        topRange === "7d"
          ? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
          : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      const totals = await prisma.rewardTransaction.groupBy({
        by: ["accountId", "type"],
        where: {
          restaurantId,
          accountId: { in: activeAccounts.map(({ account }) => account.id) },
          createdAt: { gte: since },
        },
        _sum: { points: true },
      });
      const rankTotals = new Map<string, number>();
      for (const row of totals) {
        const delta = signedPoints(row.type, row._sum.points ?? 0);
        rankTotals.set(row.accountId, (rankTotals.get(row.accountId) ?? 0) + delta);
      }
      topRanks = [...rankTotals.entries()]
        .map(([accountId, rankingPoints]) => ({ accountId, rankingPoints }))
        .filter((row) => row.rankingPoints > 0)
        .sort((a, b) => b.rankingPoints - a.rankingPoints)
        .slice(0, 5);
    } else {
      topRanks = activeAccounts
        .map(({ account, pointsBalance }) => ({ accountId: account.id, rankingPoints: pointsBalance }))
        .sort((a, b) => b.rankingPoints - a.rankingPoints)
        .slice(0, 5);
    }
    const topRankMap = new Map(topRanks.map((row) => [row.accountId, row.rankingPoints]));
    const topMembers = activeAccounts
      .filter(({ account }) => topRankMap.has(account.id))
      .sort((a, b) => (topRankMap.get(b.account.id) ?? 0) - (topRankMap.get(a.account.id) ?? 0))
      .slice(0, 5)
      .map((row) => ({ ...memberDto(row), rankingPoints: topRankMap.get(row.account.id) ?? 0 }));

    const tierCounts = {
      bronze: activeAccounts.filter(({ pointsBalance }) => pointsBalance < silver).length,
      silver: activeAccounts.filter(({ pointsBalance }) => pointsBalance >= silver && pointsBalance < gold).length,
      gold: activeAccounts.filter(({ pointsBalance }) => pointsBalance >= gold).length,
    };
    const eligibleOrders = customerIds.length
      ? await prisma.order.aggregate({
          where: { restaurantId, customerId: { in: customerIds }, status: { in: SERVED_STATUSES } },
          _avg: { total: true },
          _count: { _all: true },
        })
      : { _avg: { total: null }, _count: { _all: 0 } };
    if (isExport) {
      return NextResponse.json({
        members: accountRows.map(memberDto),
        redemptions: redemptionTransactions.flatMap((transaction) =>
          transaction.account.customer
            ? [{
                customer: transaction.account.customer.name,
                reward: transaction.label,
                pointsUsed: Math.abs(transaction.points),
                status: "REDEEMED",
                createdAt: transaction.createdAt,
              }]
            : []
        ),
      });
    }

    const recentRewards = redemptionTransactions.flatMap((transaction) =>
      transaction.account.customer
        ? [{
            id: transaction.id,
            customerId: transaction.account.customer.id,
            customerName: transaction.account.customer.name,
            customerPhone: transaction.account.customer.phone,
            customerEmail: transaction.account.customer.email,
            reward: transaction.label,
            pointsUsed: Math.abs(transaction.points),
            status: "REDEEMED",
            createdAt: transaction.createdAt,
          }]
        : []
    );

    return NextResponse.json({
      program: programValue,
      metrics: {
        totalRewardsIssued: totalRedemptions,
        loyalCustomers: activeAccounts.length,
        pointsRedeemed,
        averageOrderValue: eligibleOrders._avg.total ?? 0,
        completedLoyaltyOrders: eligibleOrders._count._all,
      },
      members,
      membersTotal: filteredAccounts.length,
      memberPages: Math.ceil(filteredAccounts.length / pageSize),
      topMembers,
      topRange: topRange === "7d" || topRange === "month" ? topRange : "all",
      tierCounts,
      rewards,
      offers,
      recentRewards,
    });
  } catch (error) {
    console.error("Load loyalty dashboard error:", error);
    return NextResponse.json({ error: "Could not load loyalty data." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const session = await requireStaff();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid loyalty request.", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const restaurantId = session.user.restaurantId;
  try {
    if (data.action === "program") {
      if (!(await hasAdminAccess(restaurantId))) {
        return NextResponse.json({ error: "Administrator permission is required." }, { status: 403 });
      }
      if (data.goldTierPoints <= data.silverTierPoints) {
        return NextResponse.json({ error: "Gold tier must require more points than Silver." }, { status: 400 });
      }
      const values = {
        name: data.name,
        description: data.description,
        pointsPerCurrency: data.pointsPerCurrency,
        silverTierPoints: data.silverTierPoints,
        goldTierPoints: data.goldTierPoints,
        redemptionDescription: data.redemptionDescription,
      };
      const program = await prisma.loyaltyProgram.upsert({
        where: { restaurantId },
        create: { restaurantId, ...values },
        update: values,
      });
      return NextResponse.json({ program });
    }

    if (data.action === "reward" || data.action === "reward-update") {
      if (!(await hasAdminAccess(restaurantId))) {
        return NextResponse.json({ error: "Administrator permission is required." }, { status: 403 });
      }
      const values = {
        name: data.name,
        description: data.description || null,
        pointsCost: data.pointsCost,
      };
      if (data.action === "reward") {
        const reward = await prisma.loyaltyReward.create({ data: { restaurantId, ...values } });
        return NextResponse.json({ reward }, { status: 201 });
      }
      const existing = await prisma.loyaltyReward.findFirst({
        where: { id: data.id, restaurantId },
        select: { id: true },
      });
      if (!existing) return NextResponse.json({ error: "Reward not found." }, { status: 404 });
      const reward = await prisma.loyaltyReward.update({
        where: { id: existing.id },
        data: { ...values, active: data.active },
      });
      return NextResponse.json({ reward });
    }

    if (data.action === "reward-delete") {
      if (!(await hasAdminAccess(restaurantId))) {
        return NextResponse.json({ error: "Administrator permission is required." }, { status: 403 });
      }
      const existing = await prisma.loyaltyReward.findFirst({
        where: { id: data.id, restaurantId },
        select: { id: true },
      });
      if (!existing) return NextResponse.json({ error: "Reward not found." }, { status: 404 });
      // Redemptions snapshot their own label and point cost, so past records survive.
      await prisma.loyaltyReward.delete({ where: { id: existing.id } });
      return NextResponse.json({ deleted: true });
    }

    if (data.action === "transaction-delete") {
      if (!(await hasAdminAccess(restaurantId))) {
        return NextResponse.json({ error: "Administrator permission is required." }, { status: 403 });
      }
      const existing = await prisma.rewardTransaction.findFirst({
        where: { id: data.id, restaurantId },
        select: { id: true, type: true },
      });
      if (!existing) return NextResponse.json({ error: "Reward record not found." }, { status: 404 });
      // Balances are summed from transactions, so removing an earn would silently take
      // points back from the member. Only redemptions are removable.
      if (existing.type !== "REDEEM") {
        return NextResponse.json(
          { error: "Only redemption records can be removed." },
          { status: 400 }
        );
      }
      await prisma.rewardTransaction.delete({ where: { id: existing.id } });
      return NextResponse.json({ deleted: true });
    }

    if (data.action === "member-delete") {
      if (!(await hasAdminAccess(restaurantId))) {
        return NextResponse.json({ error: "Administrator permission is required." }, { status: 403 });
      }
      const existing = await prisma.rewardAccount.findFirst({
        where: { id: data.id, restaurantId },
        select: { id: true },
      });
      if (!existing) return NextResponse.json({ error: "Member record not found." }, { status: 404 });
      // The membership and its points ledger go together; the customer row, their
      // orders and the discounts already printed on those bills are untouched.
      await prisma.rewardAccount.delete({ where: { id: existing.id } });
      return NextResponse.json({ deleted: true });
    }

    if (data.action === "offer" || data.action === "offer-update") {
      if (session.user.role !== "ADMIN") {
        return NextResponse.json({ error: "Administrator permission is required." }, { status: 403 });
      }
      if (data.startsAt && data.endsAt && data.endsAt < data.startsAt) {
        return NextResponse.json({ error: "Offer end date must be after its start date." }, { status: 400 });
      }
      const values = {
        name: data.name,
        description: data.description || null,
        startsAt: data.startsAt ? new Date(data.startsAt) : null,
        endsAt: data.endsAt ? new Date(data.endsAt) : null,
      };
      if (data.action === "offer") {
        const offer = await prisma.loyaltyOffer.create({ data: { restaurantId, ...values } });
        return NextResponse.json({ offer }, { status: 201 });
      }
      const existing = await prisma.loyaltyOffer.findFirst({
        where: { id: data.id, restaurantId },
        select: { id: true },
      });
      if (!existing) return NextResponse.json({ error: "Offer not found." }, { status: 404 });
      const offer = await prisma.loyaltyOffer.update({
        where: { id: existing.id },
        data: { ...values, active: data.active },
      });
      return NextResponse.json({ offer });
    }

    if (data.action === "offer-delete") {
      if (!(await hasAdminAccess(restaurantId))) {
        return NextResponse.json({ error: "Administrator permission is required." }, { status: 403 });
      }
      const existing = await prisma.loyaltyOffer.findFirst({
        where: { id: data.id, restaurantId },
        select: { id: true },
      });
      if (!existing) return NextResponse.json({ error: "Offer not found." }, { status: 404 });
      await prisma.loyaltyOffer.delete({ where: { id: existing.id } });
      return NextResponse.json({ deleted: true });
    }

    const customer = await prisma.customer.findFirst({
      where: { id: data.customerId, restaurantId },
      select: { id: true, phone: true },
    });
    if (!customer) return NextResponse.json({ error: "Customer not found." }, { status: 404 });
    if (!customer.phone) {
      throw new CustomerNeedsPhoneError("A phone number is required to create a rewards account.");
    }

    if (data.action === "adjust") {
      const result = await prisma.$transaction(async (tx) => {
        const account = await ensureRewardAccount(tx, restaurantId, customer.id);
        if (!account) throw new CustomerNeedsPhoneError();
        await lockRewardAccount(tx, account.id);
        const balance = await getRewardPointBalance(tx, account.id);
        if (balance + data.points < 0) throw new InsufficientPointsError();
        const transaction = await tx.rewardTransaction.create({
          data: {
            id: randomUUID(),
            restaurantId,
            accountId: account.id,
            staffId: session.user.id,
            type: "ADJUSTMENT",
            points: data.points,
            label: data.reason,
            idempotencyKey: `adjustment:${randomUUID()}`,
          },
        });
        return { account, transaction, pointsBalance: balance + data.points };
      });
      return NextResponse.json(result);
    }

    const reward = await prisma.loyaltyReward.findFirst({
      where: { id: data.rewardId, restaurantId, active: true },
    });
    if (!reward) return NextResponse.json({ error: "Reward not found or inactive." }, { status: 404 });

    const redemption = await prisma.$transaction(async (tx) => {
      const account = await ensureRewardAccount(tx, restaurantId, customer.id);
      if (!account?.active) throw new CustomerNeedsPhoneError("This customer is not an active loyalty member.");
      await lockRewardAccount(tx, account.id);
      const balance = await getRewardPointBalance(tx, account.id);
      if (balance < reward.pointsCost) throw new InsufficientPointsError();
      return tx.rewardTransaction.create({
        data: {
          id: randomUUID(),
          restaurantId,
          accountId: account.id,
          staffId: session.user.id,
          type: "REDEEM",
          points: -reward.pointsCost,
          label: reward.name,
          rewardKey: reward.id,
          idempotencyKey: data.idempotencyKey,
        },
      });
    });
    return NextResponse.json({
      redemption: {
        id: redemption.id,
        rewardName: redemption.label,
        pointsUsed: Math.abs(redemption.points),
        status: "REDEEMED",
        createdAt: redemption.createdAt,
      },
    }, { status: 201 });
  } catch (error) {
    if (error instanceof InsufficientPointsError) {
      return NextResponse.json({ error: "The customer does not have enough points." }, { status: 409 });
    }
    if (error instanceof CustomerNeedsPhoneError) {
      return NextResponse.json(
        { error: error.message || "A phone number is required to create a rewards account." },
        { status: 400 }
      );
    }
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
      return NextResponse.json({ error: "This transaction has already been processed." }, { status: 409 });
    }
    console.error("Update loyalty data error:", error);
    return NextResponse.json({ error: "Could not save loyalty data." }, { status: 500 });
  }
}
