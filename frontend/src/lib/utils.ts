export const ORDER_STATUSES = ["NEW", "COMPLETED", "REPORTED"] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Loyalty points credited once, when staff accepts a new order. */
export const POINTS_PER_ACCEPTED_ORDER = 10;

export const STATUS_LABELS: Record<OrderStatus, string> = {
  NEW: "New",
  COMPLETED: "Complete",
  REPORTED: "Reported",
};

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

/** Next allowed status in the kitchen flow, or null if already completed/reported */
export function nextStatus(current: string): OrderStatus | null {
  if (normalizeOrderStatus(current) === "NEW") return "COMPLETED";
  // Complete -> Reported is the explicit Save-to-Reports action, never an advance.
  return null;
}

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
