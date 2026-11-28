"use client";

/**
 * Rewards identity for guests is the contact number saved in this browser.
 * Staff sign-in is a separate NextAuth flow and is not used here.
 * The restaurant database is the source of truth for balances and rewards;
 * local storage only remembers the signed-in number and pending orders.
 */

import { orderFlowPaths, type OrderFlowRouteStyle } from "@/lib/order-pricing";
import {
  legacyRewardsCatalogKey,
  legacyRewardsLedgerKey,
  legacyRewardsPendingKey,
  legacyRewardsSessionKey,
  readLocalValue,
  rewardsCatalogKey,
  rewardsLedgerKey,
  rewardsPendingKey,
  rewardsSessionKey,
} from "@/lib/storage-keys";
import {
  claimOrders,
  emptyLedger,
  normalizeRewardPhone,
  rewardBalance,
  sortTransactions,
  type CatalogReward,
  type RewardLedger,
  type RewardProgram,
  type RewardTx,
} from "@/lib/rewards";

export type RewardSnapshot = {
  phone: string;
  balance: number;
  transactions: RewardTx[];
  created: boolean;
  awardedOrderIds: string[];
  source: "server" | "device";
};

export type RewardCatalogSnapshot = {
  program: RewardProgram | null;
  rewards: CatalogReward[];
  source: "server" | "device";
};

/** Result of checking a phone number at checkout. */
export type CheckoutRewards = {
  found: boolean;
  phone: string;
  balance: number;
  program: RewardProgram | null;
  rewards: CatalogReward[];
};

type SaveInput = {
  restaurantSlug: string;
  phone: string;
  countryCode?: string;
  name?: string | null;
  orderIds?: string[];
  tableNumber?: number | null;
};

function sessionKey(slug: string) {
  return rewardsSessionKey(slug);
}
function ledgerKey(slug: string) {
  return rewardsLedgerKey(slug);
}
function pendingKey(slug: string) {
  return rewardsPendingKey(slug);
}
function catalogKey(slug: string) {
  return rewardsCatalogKey(slug);
}

function readIds(primaryKey: string, legacyKey: string): string[] {
  try {
    const raw = readLocalValue(primaryKey, legacyKey);
    const parsed = JSON.parse(raw || "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string" && id.length > 0);
  } catch {
    return [];
  }
}

function readLedger(slug: string): RewardLedger {
  try {
    const raw = readLocalValue(ledgerKey(slug), legacyRewardsLedgerKey(slug));
    const parsed = JSON.parse(raw || "") as RewardLedger;
    if (!parsed || typeof parsed !== "object" || !parsed.accounts || !parsed.claimedOrders) return emptyLedger();
    return parsed;
  } catch {
    return emptyLedger();
  }
}

function writeLedger(slug: string, ledger: RewardLedger) {
  localStorage.setItem(ledgerKey(slug), JSON.stringify(ledger));
}

export function readRewardSession(slug: string): string | null {
  try {
    const phone = readLocalValue(sessionKey(slug), legacyRewardsSessionKey(slug));
    return phone || null;
  } catch {
    return null;
  }
}

export function writeRewardSession(slug: string, phone: string) {
  localStorage.setItem(sessionKey(slug), phone);
}

export function clearRewardSession(slug: string) {
  localStorage.removeItem(sessionKey(slug));
}

export function rememberPlacedOrder(slug: string, orderId: string) {
  const ids = readIds(pendingKey(slug), legacyRewardsPendingKey(slug));
  if (!ids.includes(orderId)) ids.push(orderId);
  localStorage.setItem(pendingKey(slug), JSON.stringify(ids.slice(-20)));
}

export function readPendingOrders(slug: string): string[] {
  return readIds(pendingKey(slug), legacyRewardsPendingKey(slug));
}

function clearPending(slug: string, orderIds: string[]) {
  const left = readPendingOrders(slug).filter((id) => !orderIds.includes(id));
  localStorage.setItem(pendingKey(slug), JSON.stringify(left));
}

export function rewardsEntryPath(
  slug: string,
  table: number,
  orderId?: string,
  style: OrderFlowRouteStyle = "slug"
) {
  const paths = orderFlowPaths(slug, table, style);
  return readRewardSession(slug) ? paths.rewards(orderId) : paths.rewardsJoin(orderId);
}

function readCachedCatalog(slug: string): RewardCatalogSnapshot | null {
  try {
    const raw = readLocalValue(catalogKey(slug), legacyRewardsCatalogKey(slug));
    const parsed = JSON.parse(raw || "null") as RewardCatalogSnapshot | null;
    if (!parsed || !Array.isArray(parsed.rewards)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function cacheCatalog(slug: string, snapshot: RewardCatalogSnapshot) {
  try {
    localStorage.setItem(catalogKey(slug), JSON.stringify(snapshot));
  } catch {
    /* Private browsing may block storage; the catalog still works online. */
  }
}

export async function loadRewardCatalog(slug: string): Promise<RewardCatalogSnapshot> {
  try {
    const res = await fetch(`/api/rewards/catalog?slug=${encodeURIComponent(slug)}`, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (res.status === 503 && data.code === "REWARDS_STORE_UNAVAILABLE") {
      const cached = readCachedCatalog(slug);
      if (cached) return cached;
      throw new Error(data.error || "Could not load rewards.");
    }
    if (!res.ok) throw new Error(data.error || "Could not load rewards.");
    const snapshot: RewardCatalogSnapshot = {
      program: data.program ?? null,
      rewards: Array.isArray(data.rewards) ? data.rewards : [],
      source: "server",
    };
    cacheCatalog(slug, snapshot);
    return snapshot;
  } catch (error) {
    if (error instanceof TypeError) {
      const cached = readCachedCatalog(slug);
      if (cached) return cached;
    }
    throw error;
  }
}

/**
 * Checkout lookup: does this phone number already have a rewards account,
 * what is the live balance, and which admin-configured rewards exist?
 * Returns null when the rewards store cannot be reached (checkout still works).
 */
export async function lookupRewardsAccount(slug: string, phone: string): Promise<CheckoutRewards | null> {
  try {
    const res = await fetch(
      `/api/rewards?slug=${encodeURIComponent(slug)}&phone=${encodeURIComponent(phone)}`,
      { cache: "no-store" }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return null;
    return {
      found: Boolean(data.account),
      phone: typeof data.phone === "string" && data.phone ? data.phone : phone,
      balance: Number(data.balance) || 0,
      program: data.program ?? null,
      rewards: Array.isArray(data.rewards) ? data.rewards : [],
    };
  } catch {
    return null;
  }
}

function snapshotFromLedger(ledger: RewardLedger, phone: string, created: boolean, awardedOrderIds: string[]): RewardSnapshot {
  const transactions = sortTransactions(ledger.accounts[phone]?.transactions ?? []);
  return {
    phone,
    balance: rewardBalance(transactions),
    transactions,
    created,
    awardedOrderIds,
    source: "device",
  };
}

async function orderDetails(orderIds: string[]): Promise<{ id: string; orderNumber: string; tableNumber: number | null; status: string }[]> {
  const details = await Promise.all(
    orderIds.map(async (id) => {
      try {
        const res = await fetch(`/api/orders/${encodeURIComponent(id)}`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.order) return { id, orderNumber: id.slice(0, 8).toUpperCase(), tableNumber: null, status: "" };
        return {
          id,
          orderNumber: String(data.order.orderNumber || id.slice(0, 8).toUpperCase()),
          tableNumber: typeof data.order.table?.tableNumber === "number" ? data.order.table.tableNumber : null,
          status: String(data.order.status ?? ""),
        };
      } catch {
        return { id, orderNumber: id.slice(0, 8).toUpperCase(), tableNumber: null, status: "" };
      }
    })
  );
  return details;
}

async function saveLocally(input: SaveInput & { phone: string }): Promise<RewardSnapshot> {
  const ledger = readLedger(input.restaurantSlug);
  const details = await orderDetails(input.orderIds ?? []);
  const result = claimOrders(
    ledger,
    input.phone,
    details
      .filter((order) => order.status === "COMPLETED")
      .map((order) => ({
        ...order,
        tableNumber: order.tableNumber ?? input.tableNumber ?? null,
      })),
    { welcomeBonus: 10 }
  );
  writeLedger(input.restaurantSlug, result.ledger);
  writeRewardSession(input.restaurantSlug, input.phone);
  clearPending(input.restaurantSlug, input.orderIds ?? []);
  return snapshotFromLedger(result.ledger, input.phone, result.created, result.awardedOrderIds);
}

function cacheServerAccount(slug: string, phone: string, transactions: RewardTx[]) {
  try {
    const ledger = readLedger(slug);
    const claimed = { ...ledger.claimedOrders };
    for (const tx of transactions) {
      if (tx.type === "EARN" && tx.orderId) claimed[tx.orderId] = phone;
    }
    writeLedger(slug, {
      claimedOrders: claimed,
      accounts: {
        ...ledger.accounts,
        [phone]: {
          phone,
          createdAt: ledger.accounts[phone]?.createdAt ?? new Date().toISOString(),
          transactions: sortTransactions(transactions),
        },
      },
    });
  } catch {
    /* Private browsing may block storage; the server account still works. */
  }
}

function asSnapshot(
  slug: string,
  data: {
    phone: string;
    balance: number;
    transactions: RewardTx[];
    created?: boolean;
    awardedOrderIds?: string[];
  }
): RewardSnapshot {
  const transactions = sortTransactions(data.transactions ?? []);
  cacheServerAccount(slug, data.phone, transactions);
  writeRewardSession(slug, data.phone);
  return {
    phone: data.phone,
    balance: rewardBalance(transactions),
    transactions,
    created: Boolean(data.created),
    awardedOrderIds: data.awardedOrderIds ?? [],
    source: "server",
  };
}

export async function saveRewardAccount(input: SaveInput): Promise<RewardSnapshot> {
  const normalized = normalizeRewardPhone(input.phone, input.countryCode ?? "+92");
  if (!normalized.ok) throw new Error(normalized.error);

  const body = {
    restaurantSlug: input.restaurantSlug,
    phone: normalized.phone,
    countryCode: input.countryCode ?? "+92",
    name: input.name ?? null,
    orderIds: input.orderIds ?? [],
    tableNumber: input.tableNumber ?? null,
  };

  try {
    const res = await fetch("/api/rewards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 503 && data.code === "REWARDS_STORE_UNAVAILABLE") {
      return await saveLocally({ ...input, phone: normalized.phone });
    }
    if (!res.ok) throw new Error(data.error || "Could not save the rewards account.");
    clearPending(input.restaurantSlug, input.orderIds ?? []);
    return asSnapshot(input.restaurantSlug, data);
  } catch (error) {
    if (error instanceof TypeError) return await saveLocally({ ...input, phone: normalized.phone });
    throw error;
  }
}

export async function loadRewardAccount(slug: string, phone: string): Promise<RewardSnapshot | null> {
  try {
    const res = await fetch(
      `/api/rewards?slug=${encodeURIComponent(slug)}&phone=${encodeURIComponent(phone)}`,
      { cache: "no-store" }
    );
    const data = await res.json().catch(() => ({}));
    if (res.status === 503 && data.code === "REWARDS_STORE_UNAVAILABLE") {
      const ledger = readLedger(slug);
      if (!ledger.accounts[phone]) return null;
      return snapshotFromLedger(ledger, phone, false, []);
    }
    if (!res.ok) throw new Error(data.error || "Could not load rewards.");
    if (!data.account) {
      const ledger = readLedger(slug);
      if (ledger.accounts[phone]) return snapshotFromLedger(ledger, phone, false, []);
      return null;
    }
    return asSnapshot(slug, data);
  } catch (error) {
    if (error instanceof TypeError) {
      const ledger = readLedger(slug);
      if (!ledger.accounts[phone]) return null;
      return snapshotFromLedger(ledger, phone, false, []);
    }
    throw error;
  }
}

export async function pointsForOrder(slug: string, orderId: string): Promise<number | null> {
  const phone = readRewardSession(slug);
  if (!phone) return null;
  try {
    const account = await loadRewardAccount(slug, phone);
    const earned = account?.transactions.find((tx) => tx.type === "EARN" && tx.orderId === orderId);
    if (earned) return earned.points;
  } catch {
    /* No confirmed points; the thank-you card stays hidden. */
  }
  return null;
}
