/** Guest rewards. Points come only from these transactions — never from a fixed balance. */

export const ORDER_REWARD_POINTS = 10;
export const DEFAULT_WELCOME_BONUS_POINTS = 10;

export const COUNTRY_CODES = [
  { id: "+92", label: "Pakistan" },
  { id: "+971", label: "UAE" },
  { id: "+966", label: "Saudi Arabia" },
  { id: "+44", label: "United Kingdom" },
  { id: "+1", label: "United States" },
] as const;

export type CountryCode = (typeof COUNTRY_CODES)[number]["id"];

export const REWARD_TYPES = ["FLAT_DISCOUNT", "PERCENT_DISCOUNT", "FREE_ITEM"] as const;
export type RewardType = (typeof REWARD_TYPES)[number];

/** A redeemable reward exactly as stored in the restaurant database (admin panel). */
export type CatalogReward = {
  id: string;
  name: string;
  description: string | null;
  /** Points required to redeem. */
  pointsCost: number;
  type: RewardType;
  /** Flat amount off, percentage off (1-100), or display value for free items. */
  value: number;
  category: string;
  imageUrl: string | null;
  /** Menu item ids this reward applies to. Empty = any item. */
  eligibleItemIds: string[];
  /** Minimum cart subtotal required. */
  minSubtotal: number | null;
};

/** Per-restaurant earning rules, configured in the admin panel. */
export type RewardProgram = {
  enabled: boolean;
  welcomeBonusPoints: number;
  pointsPerOrder: number;
};

export type RewardTx = {
  id: string;
  orderId: string | null;
  type: "EARN" | "REDEEM";
  points: number;
  label: string;
  rewardKey: string | null;
  tableNumber: number | null;
  createdAt: string;
  idempotencyKey: string | null;
};

export type RewardLedger = {
  accounts: Record<string, { phone: string; createdAt: string; transactions: RewardTx[] }>;
  /** orderId -> phone that already received the placement points */
  claimedOrders: Record<string, string>;
};

export type ClaimOrder = {
  id: string;
  orderNumber: string;
  tableNumber: number | null;
};

/** A cart line as needed to price a reward discount. */
export type RewardLine = {
  menuItemId: string;
  unitPrice: number;
  subtotal: number;
};

export function emptyLedger(): RewardLedger {
  return { accounts: {}, claimedOrders: {} };
}

export function rewardBalance(transactions: readonly RewardTx[]): number {
  return transactions.reduce((sum, tx) => sum + (tx.type === "EARN" ? tx.points : -tx.points), 0);
}

export function sortTransactions(transactions: readonly RewardTx[]): RewardTx[] {
  return [...transactions].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function countryCodeFromPhone(phone: string): CountryCode {
  const trimmed = phone.trim();
  const match = [...COUNTRY_CODES]
    .sort((a, b) => b.id.length - a.id.length)
    .find((entry) => trimmed.startsWith(entry.id));
  return match?.id ?? "+92";
}

export function normalizeRewardPhone(
  input: string,
  countryCode: string = "+92"
): { ok: true; phone: string } | { ok: false; error: string } {
  const dial = countryCode.startsWith("+") ? countryCode : `+${countryCode}`;
  const known = COUNTRY_CODES.some((entry) => entry.id === dial);
  if (!known) return { ok: false, error: "Choose a supported country code." };

  const dialDigits = dial.replace(/\D/g, "");
  let digits = input.replace(/\D/g, "");
  if (!digits) return { ok: false, error: "Enter your contact number to join Café Foodizo Rewards." };
  if (digits.startsWith(dialDigits)) digits = digits.slice(dialDigits.length);

  if (dial === "+92") {
    if (digits.startsWith("0")) digits = digits.slice(1);
    if (!/^3\d{9}$/.test(digits)) {
      return { ok: false, error: "Enter a valid Pakistani mobile number, for example 300 1234567." };
    }
    return { ok: true, phone: `+92${digits}` };
  }

  if (digits.length < 6 || digits.length > 14) {
    return { ok: false, error: "Enter a valid contact number." };
  }
  return { ok: true, phone: `${dial}${digits}` };
}

export function formatRewardPhone(phone: string): string {
  if (phone.startsWith("+92") && phone.length === 13) {
    return `+92 ${phone.slice(3, 6)} ${phone.slice(6)}`;
  }
  return phone;
}

export function parseEligibleItemIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

export function isRewardType(value: unknown): value is RewardType {
  return typeof value === "string" && (REWARD_TYPES as readonly string[]).includes(value);
}

/** Human description of what a reward gives, e.g. "Rs. 200 off" or "10% off". */
export function describeRewardValue(reward: Pick<CatalogReward, "type" | "value">): string {
  if (reward.type === "PERCENT_DISCOUNT") return `${Math.round(reward.value)}% off`;
  if (reward.type === "FREE_ITEM") return "Free item";
  return `Rs. ${Math.round(reward.value)} off`;
}

/**
 * Loyalty rewards are stored as wording only ("10% Discount", "20%", "Rs. 200 Off"),
 * so the discount has to be read back out of the name and description. Returns
 * null when the wording describes no money-off reward, which means the reward
 * simply frees one item in the cart.
 */
export function parseRewardWording(
  name: string | null | undefined,
  description: string | null | undefined = null
): { type: RewardType; value: number } | null {
  const text = `${name ?? ""} ${description ?? ""}`.trim();
  if (!text) return null;

  const percent = text.match(/(\d{1,3})\s*(?:%|percent\b)/i);
  if (percent) {
    const value = Math.min(100, Math.max(1, Number(percent[1])));
    if (Number.isFinite(value)) return { type: "PERCENT_DISCOUNT", value };
  }

  // Only read a rupee amount as a flat discount when the wording clearly sells one.
  if (/\b(off|discount|save)\b/i.test(text)) {
    const flat = text.match(/(?:rs\.?|pkr|rupees?)\s*([\d][\d,]*)/i) ?? text.match(/\b([\d][\d,]*)\s*(?:off|discount)\b/i);
    if (flat) {
      const value = Math.round(Number(flat[1].replace(/,/g, "")));
      if (Number.isFinite(value) && value > 0) return { type: "FLAT_DISCOUNT", value };
    }
  }

  return null;
}

function roundMoney(value: number): number {
  return Math.round(value);
}

/**
 * Discount a reward gives against the current cart, in rupees.
 * Never exceeds the cart subtotal. Returns 0 when the reward cannot apply.
 */
export function computeRewardDiscount(
  reward: Pick<CatalogReward, "type" | "value" | "eligibleItemIds" | "minSubtotal">,
  lines: readonly RewardLine[]
): number {
  const subtotal = lines.reduce((sum, line) => sum + line.subtotal, 0);
  if (subtotal <= 0) return 0;
  if (reward.minSubtotal != null && subtotal < reward.minSubtotal) return 0;

  if (reward.type === "FLAT_DISCOUNT") {
    if (!(reward.value > 0)) return 0;
    return Math.min(roundMoney(reward.value), subtotal);
  }

  if (reward.type === "PERCENT_DISCOUNT") {
    const percent = Math.min(100, Math.max(0, reward.value));
    if (!(percent > 0)) return 0;
    return Math.min(roundMoney((subtotal * percent) / 100), subtotal);
  }

  // FREE_ITEM — one eligible item in the cart is free (its unit price).
  const eligible = reward.eligibleItemIds.length
    ? lines.filter((line) => reward.eligibleItemIds.includes(line.menuItemId))
    : lines;
  if (!eligible.length) return 0;
  const mostExpensive = Math.max(...eligible.map((line) => line.unitPrice));
  return Math.min(roundMoney(mostExpensive), subtotal);
}

/** Full eligibility check used by the checkout UI and the order endpoint. */
export function rewardApplicability(
  reward: Pick<CatalogReward, "id" | "name" | "pointsCost" | "type" | "value" | "eligibleItemIds" | "minSubtotal">,
  balance: number,
  lines: readonly RewardLine[]
): { eligible: boolean; discount: number; reason: string | null } {
  const subtotal = lines.reduce((sum, line) => sum + line.subtotal, 0);
  if (balance < reward.pointsCost) {
    const short = reward.pointsCost - balance;
    return {
      eligible: false,
      discount: 0,
      reason: `You need ${short} more ${short === 1 ? "point" : "points"} to use ${reward.name}.`,
    };
  }
  if (reward.minSubtotal != null && subtotal < reward.minSubtotal) {
    return {
      eligible: false,
      discount: 0,
      reason: `Add Rs. ${roundMoney(reward.minSubtotal - subtotal)} more to use ${reward.name}.`,
    };
  }
  if (reward.type === "FREE_ITEM" && reward.eligibleItemIds.length) {
    const hasEligible = lines.some((line) => reward.eligibleItemIds.includes(line.menuItemId));
    if (!hasEligible) {
      return { eligible: false, discount: 0, reason: `Add an eligible item to use ${reward.name}.` };
    }
  }
  const discount = computeRewardDiscount(reward, lines);
  if (discount <= 0) {
    return { eligible: false, discount: 0, reason: `${reward.name} does not apply to this cart.` };
  }
  return { eligible: true, discount, reason: null };
}

export type ClaimOptions = {
  /** Points granted once when the account is first created in this ledger. */
  welcomeBonus?: number;
  /** Points granted per claimed order. */
  pointsPerOrder?: number;
};

export function claimOrders(
  ledger: RewardLedger,
  phone: string,
  orders: ClaimOrder[],
  options: ClaimOptions = {},
  now = new Date(),
  createId: () => string = () => `tx_${Math.random().toString(36).slice(2, 10)}`
): { ledger: RewardLedger; created: boolean; awardedOrderIds: string[] } {
  const pointsPerOrder = options.pointsPerOrder ?? ORDER_REWARD_POINTS;
  const existing = ledger.accounts[phone];
  const created = !existing;
  let transactions = existing?.transactions ?? [];
  const claimed = { ...ledger.claimedOrders };
  const awardedOrderIds: string[] = [];

  if (created && (options.welcomeBonus ?? 0) > 0) {
    transactions = [
      ...transactions,
      {
        id: createId(),
        orderId: null,
        type: "EARN",
        points: options.welcomeBonus as number,
        label: "Welcome bonus",
        rewardKey: null,
        tableNumber: null,
        createdAt: now.toISOString(),
        idempotencyKey: `welcome:${phone}`,
      },
    ];
  }

  for (const order of orders) {
    if (!order.id || claimed[order.id]) continue;
    if (transactions.some((tx) => tx.type === "EARN" && tx.orderId === order.id)) {
      claimed[order.id] = phone;
      continue;
    }
    const createdAt = new Date(now.getTime() + awardedOrderIds.length).toISOString();
    transactions = [
      ...transactions,
      {
        id: createId(),
        orderId: order.id,
        type: "EARN",
        points: pointsPerOrder,
        label: `Order #${order.orderNumber}`,
        rewardKey: null,
        tableNumber: order.tableNumber,
        createdAt,
        idempotencyKey: `earn:${order.id}`,
      },
    ];
    claimed[order.id] = phone;
    awardedOrderIds.push(order.id);
  }

  return {
    created,
    awardedOrderIds,
    ledger: {
      claimedOrders: claimed,
      accounts: {
        ...ledger.accounts,
        [phone]: {
          phone,
          createdAt: existing?.createdAt ?? now.toISOString(),
          transactions,
        },
      },
    },
  };
}

export function redeemReward(
  ledger: RewardLedger,
  phone: string,
  reward: Pick<CatalogReward, "id" | "name" | "pointsCost">,
  idempotencyKey: string,
  tableNumber: number | null = null,
  now = new Date(),
  createId: () => string = () => `tx_${Math.random().toString(36).slice(2, 10)}`
): { ledger: RewardLedger; error?: string; redeemed: boolean } {
  const account = ledger.accounts[phone];
  if (!account) return { ledger, redeemed: false, error: "Join Café Foodizo Rewards before redeeming." };
  if (account.transactions.some((tx) => tx.idempotencyKey === idempotencyKey)) {
    return { ledger, redeemed: false };
  }
  const balance = rewardBalance(account.transactions);
  if (balance < reward.pointsCost) {
    const short = reward.pointsCost - balance;
    return {
      ledger,
      redeemed: false,
      error: `You need ${short} more ${short === 1 ? "point" : "points"} to redeem ${reward.name}.`,
    };
  }
  const tx: RewardTx = {
    id: createId(),
    orderId: null,
    type: "REDEEM",
    points: reward.pointsCost,
    label: `Redeemed · ${reward.name}`,
    rewardKey: reward.id,
    tableNumber,
    createdAt: now.toISOString(),
    idempotencyKey,
  };
  return {
    redeemed: true,
    ledger: {
      ...ledger,
      accounts: {
        ...ledger.accounts,
        [phone]: { ...account, transactions: [...account.transactions, tx] },
      },
    },
  };
}
