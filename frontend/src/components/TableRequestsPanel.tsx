"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, ClipboardList, Phone, Check, WifiOff } from "lucide-react";
import { toast } from "@/components/ToastProvider";
import { ApiError, apiJson } from "@/lib/api";
import { announceNewOrder } from "@/lib/orderSound";

type TableRequest = {
  id: string;
  type: string;
  message: string;
  status: string;
  tableNumber: number;
  createdAt: string;
};

type TableRequestsPayload = {
  requests?: TableRequest[];
};

function requestToastMessage(r: TableRequest) {
  const kind =
    r.type === "WAITER"
      ? "Call Waiter"
      : r.type === "BILL"
        ? "Request Bill"
        : r.type;
  const detail = (r.message || "").trim();
  if (detail && detail.toLowerCase() !== kind.toLowerCase()) {
    return `Table ${r.tableNumber}: ${detail}`;
  }
  return `Table ${r.tableNumber}: ${kind}`;
}

/** Spoken alert for a fresh request, e.g. "Table No. 1 needs a waiter". */
function requestVoiceMessage(r: TableRequest) {
  const need = r.type === "WAITER" ? "a waiter" : r.type === "BILL" ? "a bill" : "attention";
  return `Table No. ${r.tableNumber} needs ${need}`;
}

export function TableRequestsPanel({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [requests, setRequests] = useState<TableRequest[]>([]);
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const knownIds = useRef<Set<string>>(new Set());
  const primed = useRef(false);
  const [hasNew, setHasNew] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const pending = requests.filter((r) => r.status === "PENDING");

  const load = useCallback(async () => {
    try {
      const data = await apiJson<TableRequestsPayload>("/api/dashboard/table-requests?status=PENDING", {
        cache: "no-store",
      });
      const items: TableRequest[] = data.requests ?? [];
      setRequests(items);
      setOffline(false);

      // First poll: remember existing requests without toasting.
      if (!primed.current) {
        for (const item of items) {
          knownIds.current.add(item.id);
        }
        primed.current = true;
        return;
      }

      for (const item of items) {
        if (!knownIds.current.has(item.id)) {
          knownIds.current.add(item.id);
          setHasNew(true);
          toast.info(requestToastMessage(item));
          // Same voice channel as new orders, so Profile → Printer Settings mutes both.
          void announceNewOrder(requestVoiceMessage(item));
        }
      }
    } catch {
      // Transient failure: keep the last good list on screen, flag the connection
      // subtly, and never toast here (the poll runs every few seconds).
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    const initialLoad = setTimeout(load, 0);
    const id = setInterval(load, 4000);
    return () => {
      clearTimeout(initialLoad);
      clearInterval(id);
    };
  }, [load]);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!panelRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", onDocClick);
    }
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  async function acknowledge(id: string) {
    if (ackingId) return;
    setAckingId(id);
    try {
      await apiJson("/api/dashboard/table-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status: "ACKNOWLEDGED" }),
      });
      setRequests((prev) => prev.filter((r) => r.id !== id));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Could not acknowledge the request.");
    } finally {
      setAckingId(null);
    }
  }

  return (
    <div ref={panelRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setHasNew(false);
        }}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg-card)] text-[var(--gold)] transition hover:border-[var(--gold)]/40 hover:bg-[var(--gold)]/10"
      >
        <Bell className="h-4 w-4" />
        {pending.length > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--danger)] px-1 text-[9px] font-bold leading-none text-white">
            {pending.length > 9 ? "9+" : pending.length}
          </span>
        )}
        {hasNew && pending.length > 0 && (
          <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[var(--danger)] ring-2 ring-[var(--bg-card)]" />
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(100vw-2rem,340px)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-card)] shadow-[var(--shadow)]">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-soft)] px-3.5 py-2.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Notifications
            </p>
            <span className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] tabular-nums text-[var(--text-dim)]">
              {pending.length}
            </span>
          </div>
          {offline && (
            <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--orange)]/[0.08] px-3.5 py-2 text-[11px] text-[var(--orange)]">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              Connection lost — retrying…
            </div>
          )}
          <ul className="max-h-80 overflow-y-auto">
            {pending.length === 0 ? (
              <li className="px-4 py-8 text-center text-sm text-[var(--text-dim)]">
                No pending notifications
              </li>
            ) : (
              pending.map((r) => (
                <li
                  key={r.id}
                  className="flex items-start gap-3 border-b border-[var(--border)] px-3.5 py-3 transition hover:bg-[var(--bg-soft)]/80 last:border-0"
                >
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--gold)]/15 text-[var(--gold)]">
                    {r.type === "WAITER" ? (
                      <Phone className="h-3.5 w-3.5" />
                    ) : (
                      <ClipboardList className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium leading-snug text-[var(--text)]">
                      {r.message}
                    </p>
                    <p className="mt-1 text-[10px] text-[var(--text-dim)]">
                      Table {r.tableNumber} · {new Date(r.createdAt).toLocaleTimeString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={ackingId === r.id}
                    onClick={() => acknowledge(r.id)}
                    title="Acknowledge"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] text-[var(--success)] transition hover:border-[var(--success)]/40 hover:bg-[var(--success)]/10 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
