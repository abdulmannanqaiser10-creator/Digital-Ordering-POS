"use client";

import { useEffect, useRef } from "react";
import { toast } from "@/components/ToastProvider";
import { apiJson } from "@/lib/api";
import { isWalkinCustomer } from "@/lib/utils";
import { announceNewOrder } from "@/lib/orderSound";

type MiniOrder = {
  id: string;
  orderNumber: string;
  customerName: string;
  status: string;
  createdAt: string;
  table?: { tableNumber?: number } | null;
};

type OrdersPayload = {
  orders?: MiniOrder[];
};

/**
 * Headless new-order watcher. It stays mounted in the shell so the toast and the
 * voice alert keep working, but it no longer paints controls in the header —
 * muting now lives in Profile → Printer Settings.
 */
export function OrderNotifications() {
  const seen = useRef<Set<string>>(new Set());
  const primed = useRef(false);
  const polling = useRef(false);

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      if (polling.current) return;
      polling.current = true;
      try {
        const data = await apiJson<OrdersPayload>("/api/dashboard/orders", { cache: "no-store" });
        const orders = (data.orders ?? []) as MiniOrder[];
        if (cancelled) return;
        if (!primed.current) {
          for (const o of orders) seen.current.add(o.id);
          primed.current = true;
          return;
        }
        const newcomers = orders
          .filter((order) => !seen.current.has(order.id))
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        for (const order of newcomers) seen.current.add(order.id);
        for (const order of newcomers) {
          const tableNumber = order.table?.tableNumber;
          // Counter orders borrow the lowest table id, so the walk-in name wins over it.
          const announcement = isWalkinCustomer(order.customerName)
            ? "New Order, Walk-in Customer"
            : Number.isInteger(tableNumber) && Number(tableNumber) > 0
              ? `New Order Table No ${tableNumber}`
              : "New Order Received";
          toast.success(`${announcement} · ${order.orderNumber}`);
          await announceNewOrder(announcement);
        }
      } catch {
        /* Transient failure: retry on the next interval, never toast here. */
      } finally {
        polling.current = false;
      }
    }
    void poll();
    const id = setInterval(() => void poll(), 4000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  return null;
}
