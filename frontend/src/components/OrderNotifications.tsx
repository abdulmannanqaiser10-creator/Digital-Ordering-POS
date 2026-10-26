"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, WifiOff, Volume2, VolumeX } from "lucide-react";
import { toast } from "@/components/ToastProvider";
import { apiJson } from "@/lib/api";
import { announceNewOrder, isOrderSoundEnabled, setOrderSoundEnabled } from "@/lib/orderSound";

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

export function OrderNotifications() {
  const seen = useRef<Set<string>>(new Set());
  const primed = useRef(false);
  const polling = useRef(false);
  const [enabled, setEnabled] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const [offline, setOffline] = useState(false);
  const [latest, setLatest] = useState<MiniOrder | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setEnabled(isOrderSoundEnabled()), 0);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      if (polling.current) return;
      polling.current = true;
      try {
        const data = await apiJson<OrdersPayload>("/api/dashboard/orders", { cache: "no-store" });
        const orders = (data.orders ?? []) as MiniOrder[];
        if (cancelled) return;
        setOffline(false);
        if (!primed.current) {
          for (const o of orders) seen.current.add(o.id);
          primed.current = true;
          return;
        }
        const newcomers = orders
          .filter((order) => !seen.current.has(order.id))
          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
        for (const order of newcomers) seen.current.add(order.id);
        for (const o of newcomers) {
          setLatest(o);
          const tableNumber = o.table?.tableNumber;
          const announcement = Number.isInteger(tableNumber) && Number(tableNumber) > 0
            ? `New Order Table No ${tableNumber}`
            : "New Order Received";
          toast.success(`${announcement} · ${o.orderNumber}`);
          const result = await announceNewOrder(tableNumber ?? null);
          if (result === "blocked") setBlocked(true);
        }
      } catch {
        /* Reconnect on next interval; keep the last known state and never toast here. */
        if (!cancelled) setOffline(true);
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

  function toggleSound() {
    const next = !enabled;
    setEnabled(next);
    setOrderSoundEnabled(next);
    setBlocked(false);
  }

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={toggleSound}
        aria-label={enabled ? "Mute new order announcements" : "Enable new order announcements"}
        aria-pressed={enabled}
        title={enabled ? "Mute order sound" : "Enable order sound"}
        className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition ${
          enabled
            ? "border-[var(--gold)]/40 bg-[var(--gold)]/10 text-[var(--gold-dim)]"
            : "border-[var(--border)] bg-[var(--bg-card)] text-[var(--text-muted)]"
        } hover:border-[var(--gold)]/50 hover:text-[var(--gold-bright)]`}
      >
        {enabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
      </button>
      <span
        className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg border bg-[var(--bg-card)] transition ${
          offline
            ? "border-[var(--orange)]/50 text-[var(--orange)]"
            : "border-[var(--border)] text-[var(--text-muted)]"
        }`}
      >
        {offline ? <WifiOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
        {latest && !offline && (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[var(--gold)]" />
        )}
      </span>
      {offline && (
        <span className="hidden max-w-[140px] text-[10px] leading-tight text-[var(--orange)] lg:block">
          Connection lost — retrying…
        </span>
      )}
      {blocked && enabled && !offline && (
        <span className="hidden max-w-[140px] text-[10px] leading-tight text-[var(--text-dim)] lg:block">
          Click the page to enable sound
        </span>
      )}
    </div>
  );
}
