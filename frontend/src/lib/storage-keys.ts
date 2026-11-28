/** Local storage / session storage keys — prefer `lex-*` with `4am-*` fallback for migration. */

export function cartStorageKey(slug: string, table: number) {
  return `lex-cart:${slug}:${table}`;
}

export function legacyCartStorageKey(slug: string, table: number) {
  return `4am-cart:${slug}:${table}`;
}

export function submitStorageKey(slug: string, table: number) {
  return `lex-submit:${slug}:${table}`;
}

export function legacySubmitStorageKey(slug: string, table: number) {
  return `4am-submit:${slug}:${table}`;
}

export function rewardsSessionKey(slug: string) {
  return `lex-rewards-session:v1:${slug}`;
}

export function legacyRewardsSessionKey(slug: string) {
  return `4am-rewards-session:v1:${slug}`;
}

export function rewardsLedgerKey(slug: string) {
  return `lex-rewards-ledger:v1:${slug}`;
}

export function legacyRewardsLedgerKey(slug: string) {
  return `4am-rewards-ledger:v1:${slug}`;
}

export function rewardsPendingKey(slug: string) {
  return `lex-rewards-pending:v1:${slug}`;
}

export function legacyRewardsPendingKey(slug: string) {
  return `4am-rewards-pending:v1:${slug}`;
}

export function rewardsCatalogKey(slug: string) {
  return `lex-rewards-catalog:v1:${slug}`;
}

export function legacyRewardsCatalogKey(slug: string) {
  return `4am-rewards-catalog:v1:${slug}`;
}

export function readSessionValue(primaryKey: string, legacyKey: string): string | null {
  try {
    return sessionStorage.getItem(primaryKey) ?? sessionStorage.getItem(legacyKey);
  } catch {
    return null;
  }
}

export function readLocalValue(primaryKey: string, legacyKey: string): string | null {
  try {
    return localStorage.getItem(primaryKey) ?? localStorage.getItem(legacyKey);
  } catch {
    return null;
  }
}

export function readCartSession(slug: string, table: number): string | null {
  return readSessionValue(cartStorageKey(slug, table), legacyCartStorageKey(slug, table));
}

export function readSubmitSession(slug: string, table: number): string | null {
  return readSessionValue(submitStorageKey(slug, table), legacySubmitStorageKey(slug, table));
}