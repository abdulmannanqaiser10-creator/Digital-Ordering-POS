import type { Prisma } from "@prisma/client";
import { isReportedOrder } from "@/lib/utils";

export type ReportView = "sales" | "orders" | "menu" | "pnl";

export type LoadedOrder = Prisma.OrderGetPayload<{
  include: {
    items: { include: { menuItem: { include: { category: { select: { name: true } } } } } };
    table: { select: { tableNumber: true } };
    payments: true;
  };
}>;

export function startOfDay(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
}

export function dayKey(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseOptions(raw: string | null | undefined) {
  if (!raw) return { variant: null as string | null, addOns: [] as { name: string; price: number }[], combo: false };
  try {
    const parsed = JSON.parse(raw) as {
      variant?: string;
      addOns?: { name?: string; price?: number }[];
      combo?: boolean;
      deal?: boolean;
    };
    return {
      variant: parsed.variant ?? null,
      addOns: (parsed.addOns ?? [])
        .filter((a) => a?.name)
        .map((a) => ({ name: String(a.name), price: Number(a.price) || 0 })),
      combo: Boolean(parsed.combo || parsed.deal),
    };
  } catch {
    return { variant: null, addOns: [] as { name: string; price: number }[], combo: false };
  }
}

export function isRefunded(order: LoadedOrder) {
  return order.payments.some((p) => p.status === "REFUNDED");
}

export function isEligibleSale(order: LoadedOrder) {
  return isReportedOrder(order.status) && !isRefunded(order);
}

export function orderTypeLabel(type: string) {
  if (type === "TAKE_AWAY") return "Takeaway";
  if (type === "DELIVERY") return "Delivery";
  return "Dine-in";
}

export function paymentMethodOf(order: LoadedOrder) {
  const paid = order.payments.find((p) => p.status === "PAID") ?? order.payments[0];
  return paid?.method ?? "UNRECORDED";
}

export function rangeForPreset(preset: string, fromParam: string, toParam: string) {
  const now = new Date();
  if (preset === "daily" || preset === "today") {
    const k = dayKey(now);
    return { from: startOfDay(k), to: endOfDay(k), fromParam: k, toParam: k };
  }
  if (preset === "hourly") {
    const k = dayKey(now);
    return { from: startOfDay(k), to: endOfDay(k), fromParam: k, toParam: k };
  }
  if (preset === "weekly") {
    const start = new Date(now);
    start.setDate(now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    return { from: start, to: endOfDay(dayKey(now)), fromParam: dayKey(start), toParam: dayKey(now) };
  }
  if (preset === "monthly") {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: start, to: endOfDay(dayKey(now)), fromParam: dayKey(start), toParam: dayKey(now) };
  }
  if (preset === "yearly") {
    const start = new Date(now.getFullYear(), 0, 1);
    return { from: start, to: endOfDay(dayKey(now)), fromParam: dayKey(start), toParam: dayKey(now) };
  }
  return {
    from: startOfDay(fromParam),
    to: endOfDay(toParam),
    fromParam,
    toParam,
  };
}

function endOfDay(s: string) {
  const d = startOfDay(s);
  d.setHours(23, 59, 59, 999);
  return d;
}
