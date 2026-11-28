export const ORDER_STATUSES = ["NEW", "COMPLETED", "REPORTED"] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Loyalty points credited once, when staff accepts a new order. */
export const POINTS_PER_ACCEPTED_ORDER = 10;

export const STATUS_LABELS: Record<OrderStatus, string> = {
  NEW: "New",
  // Legacy rows still hold COMPLETED; acceptance now lands on REPORTED directly.
  COMPLETED: "Reported",
  REPORTED: "Reported",
};

/**
 * `Order.customerName` sentinel for counter orders. Both apps write and compare this
 * exact string, so it stays as-is in the database while the UI says "Walk-in Customer".
 */
export const WALKIN_CUSTOMER_NAME = "Walking Customer";

export const WALKIN_CUSTOMER_LABEL = "Walk-in Customer";

/** True for counter orders, tolerant of the renamed display value. */
export function isWalkinCustomer(name: string | null | undefined): boolean {
  const value = (name ?? "").trim().toLowerCase().replace(/[\s_]+/g, " ");
  return value === "walking customer" || value === "walk-in customer" || value === "walkin customer";
}

/** Label shown on screens and receipts for the persisted counter-order sentinel. */
export function customerDisplayName(name: string | null | undefined): string {
  return isWalkinCustomer(name) ? WALKIN_CUSTOMER_LABEL : (name ?? "");
}

/**
 * `Order.status` is a plain String column, so rows written before this collapse can still
 * carry ACCEPTED / PREPARING / READY. They are no longer selectable anywhere and are read as New.
 */
const LEGACY_TO_CURRENT: Record<string, OrderStatus> = {
  ACCEPTED: "NEW",
  PREPARING: "NEW",
  READY: "NEW",
};

const STATUS_TEXT: Record<string, string> = {
  ...STATUS_LABELS,
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};

export function normalizeOrderStatus(status: string): string {
  return LEGACY_TO_CURRENT[status] ?? status;
}

export function statusLabel(status: string): string {
  const current = normalizeOrderStatus(status);
  return STATUS_TEXT[current] ?? current.replace(/_/g, " ").toLowerCase();
}

/** Orders that count toward report revenue (saved out of kitchen Completed). */
export function isReportedOrder(status: string): boolean {
  return status === "COMPLETED" || status === "REPORTED";
}

/** Next allowed status in the kitchen flow, or null if already accepted/reported */
export function nextStatus(current: string): OrderStatus | null {
  // Accepting a new order reports it in one step; there is no separate save-to-reports action.
  if (normalizeOrderStatus(current) === "NEW") return "REPORTED";
  return null;
}

/** Statuses a customer may still modify via the digital menu */
const EDITABLE_CUSTOMER_STATUSES = new Set(["NEW", "ACCEPTED"]);

export function isCustomerEditable(status: string): boolean {
  if (EDITABLE_CUSTOMER_STATUSES.has(status)) return true;
  return normalizeOrderStatus(status) === "NEW";
}

/** Orders older than this are treated as stale when matching an active session */
export const ACTIVE_SESSION_WINDOW_MS = 6 * 60 * 60 * 1000;

export function formatMoney(amount: number): string {
  return `Rs. ${new Intl.NumberFormat("en-PK").format(Math.round(amount))}`;
}

export function parseJsonObject(value: string | null | undefined): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {
    /* ignore */
  }
  return {};
}
