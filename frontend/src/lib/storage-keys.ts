/** Session/local storage keys — migrate 4am-* → foodizo-* on read. */

const CART_PREFIXES = ["foodizo-cart:", "4am-cart:"] as const;
const SUBMIT_PREFIXES = ["foodizo-submit:", "4am-submit:"] as const;

export function cartStorageKey(slug: string, tableNumber: number) {
  return `foodizo-cart:${slug}:${tableNumber}`;
}

export function submitStorageKey(slug: string, tableNumber: number) {
  return `foodizo-submit:${slug}:${tableNumber}`;
}

function legacyCartKey(slug: string, tableNumber: number) {
  return `4am-cart:${slug}:${tableNumber}`;
}

function legacySubmitKey(slug: string, tableNumber: number) {
  return `4am-submit:${slug}:${tableNumber}`;
}

/** Read cart JSON from new key, else migrate from legacy 4am key. */
export function readCartRaw(slug: string, tableNumber: number): string | null {
  try {
    const next = cartStorageKey(slug, tableNumber);
    const current = sessionStorage.getItem(next);
    if (current != null) return current;
    const legacy = sessionStorage.getItem(legacyCartKey(slug, tableNumber));
    if (legacy != null) {
      sessionStorage.setItem(next, legacy);
      return legacy;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCartRaw(slug: string, tableNumber: number, value: string) {
  sessionStorage.setItem(cartStorageKey(slug, tableNumber), value);
}

export function clearCartStorage(slug: string, tableNumber: number) {
  try {
    for (const prefix of CART_PREFIXES) {
      sessionStorage.removeItem(`${prefix}${slug}:${tableNumber}`);
    }
    for (const prefix of SUBMIT_PREFIXES) {
      sessionStorage.removeItem(`${prefix}${slug}:${tableNumber}`);
    }
  } catch {
    /* ignore */
  }
}

export function readSubmitId(slug: string, tableNumber: number): string | null {
  try {
    const next = submitStorageKey(slug, tableNumber);
    const current = sessionStorage.getItem(next);
    if (current) return current;
    const legacy = sessionStorage.getItem(legacySubmitKey(slug, tableNumber));
    if (legacy) {
      sessionStorage.setItem(next, legacy);
      return legacy;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeSubmitId(slug: string, tableNumber: number, value: string) {
  sessionStorage.setItem(submitStorageKey(slug, tableNumber), value);
}

type RewardKeyKind = "session" | "ledger" | "pending" | "catalog";

const REWARD_KEY: Record<RewardKeyKind, { next: string; legacy: string }> = {
  session: { next: "foodizo-rewards-session:v1:", legacy: "4am-rewards-session:v1:" },
  ledger: { next: "foodizo-rewards-ledger:v1:", legacy: "4am-rewards-ledger:v1:" },
  pending: { next: "foodizo-rewards-pending:v1:", legacy: "4am-rewards-pending:v1:" },
  catalog: { next: "foodizo-rewards-catalog:v1:", legacy: "4am-rewards-catalog:v1:" },
};

function rewardKey(kind: RewardKeyKind, slug: string, variant: "next" | "legacy") {
  return `${REWARD_KEY[kind][variant]}${slug}`;
}

/** Read a rewards localStorage value, migrating from 4am-* when needed. */
export function readRewardStorage(kind: RewardKeyKind, slug: string): string | null {
  try {
    const next = rewardKey(kind, slug, "next");
    const current = localStorage.getItem(next);
    if (current != null) return current;
    const legacy = localStorage.getItem(rewardKey(kind, slug, "legacy"));
    if (legacy != null) {
      localStorage.setItem(next, legacy);
      return legacy;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeRewardStorage(kind: RewardKeyKind, slug: string, value: string) {
  localStorage.setItem(rewardKey(kind, slug, "next"), value);
}

export function removeRewardStorage(kind: RewardKeyKind, slug: string) {
  try {
    localStorage.removeItem(rewardKey(kind, slug, "next"));
    localStorage.removeItem(rewardKey(kind, slug, "legacy"));
  } catch {
    /* ignore */
  }
}
