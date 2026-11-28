"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Copy, ExternalLink, QrCode, Plus, Table2, X } from "lucide-react";
import { ApiError, apiJson } from "@/lib/api";
import { EmptyBlock, ErrorBlock, LoadingBlock } from "@/components/StateBlocks";
import { toast } from "@/components/ToastProvider";

type TableRow = {
  id: string;
  tableNumber: number;
  uniqueCode: string;
  active: boolean;
};

type MenuState = { table: TableRow; top: number; left: number } | null;

export function TablesManager() {
  const [tables, setTables] = useState<TableRow[]>([]);
  const [tableNumber, setTableNumber] = useState("");
  /** Cafe Foodizo floor plan — only four tables are shown in the POS UI. */
  const DISPLAY_TABLE_LIMIT = 4;
  const [origin, setOrigin] = useState("");
  const [menu, setMenu] = useState<MenuState>(null);
  const [qr, setQr] = useState<{ table: TableRow; dataUrl: string | null; error: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await apiJson<{ tables?: TableRow[]; slug?: string | null }>(
        "/api/dashboard/tables",
        { cache: "no-store" }
      );
      setTables(data.tables ?? []);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load tables.");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
      // Same POS host serves /lex/t/N — prefer APP_URL, then SITE_URL, then window origin.
      const menuBase = (
        process.env.NEXT_PUBLIC_APP_URL ||
        process.env.NEXT_PUBLIC_SITE_URL ||
        window.location.origin
      ).replace(/\/$/, "");
      setOrigin(menuBase);
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!menu) return;
    function close(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenu(null);
    }
    function onScroll() {
      setMenu(null);
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
    };
  }, [menu]);

  function retryLoad() {
    setRetrying(true);
    void load();
  }

  function tableUrl(n: number) {
    return `${origin}/lex/t/${n}`;
  }

  async function createTable(e: React.FormEvent) {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    try {
      const data = await apiJson<{ table?: TableRow }>("/api/dashboard/tables", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tableNumber: Number(tableNumber) }),
      });
      toast.success(`Table ${data.table?.tableNumber ?? tableNumber} created.`);
      setTableNumber("");
      await load();
    } catch (e2) {
      toast.error(e2 instanceof ApiError ? e2.message : "Could not create the table.");
    } finally {
      setCreating(false);
    }
  }

  async function copyUrl(table: TableRow) {
    const url = tableUrl(table.tableNumber);
    try {
      await navigator.clipboard.writeText(url);
      toast.success(`Table ${table.tableNumber} URL copied.`);
    } catch {
      toast.error("Clipboard blocked — select the URL and copy manually.");
    }
    setMenu(null);
  }

  function openMenu(table: TableRow) {
    window.open(tableUrl(table.tableNumber), "_blank", "noopener,noreferrer");
    setMenu(null);
  }

  async function showQr(table: TableRow) {
    setMenu(null);
    setQr({ table, dataUrl: null, error: false });
    try {
      const dataUrl = await QRCode.toDataURL(tableUrl(table.tableNumber), { width: 512, margin: 2, errorCorrectionLevel: "M" });
      setQr({ table, dataUrl, error: false });
    } catch {
      setQr({ table, dataUrl: null, error: true });
    }
  }

  function downloadQr() {
    if (!qr?.dataUrl) return;
    const a = document.createElement("a");
    a.href = qr.dataUrl;
    a.download = `foodizo-table-${qr.table.tableNumber}-qr.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function printQr() {
    if (!qr?.dataUrl) return;
    const w = window.open("", "_blank", "noopener,noreferrer,width=420,height=560");
    if (!w) {
      toast.error("Pop-up blocked — allow pop-ups to print the QR.");
      return;
    }
    w.document.write(`<!doctype html><html><head><title>Table ${qr.table.tableNumber} QR</title>
      <style>body{font-family:Arial,sans-serif;text-align:center;padding:24px}img{width:280px;height:280px}h2{margin:8px 0 4px}p{color:#555;margin:0 0 16px;word-break:break-all;font-size:12px}</style>
      </head><body><h2>Cafe Foodizo · Table ${qr.table.tableNumber}</h2><img src="${qr.dataUrl}" alt="Table ${qr.table.tableNumber} QR"/><p>${tableUrl(qr.table.tableNumber)}</p>
      <script>window.onload=function(){window.print()}</script></body></html>`);
    w.document.close();
  }

  function openMenuFor(table: TableRow, el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    setMenu({ table, top: rect.bottom + 6, left: Math.min(rect.left, window.innerWidth - 220) });
  }

  const visibleTables = [...tables]
    .sort((a, b) => a.tableNumber - b.tableNumber)
    .slice(0, DISPLAY_TABLE_LIMIT);

  if (loading) return <LoadingBlock label="Loading tables…" />;

  if (error && tables.length === 0) {
    return <ErrorBlock message={error} onRetry={retryLoad} retrying={retrying} />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--text)]">Tables</h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Four dining tables with menu URLs for NFC cards and QR codes.
        </p>
      </div>

      {visibleTables.length < DISPLAY_TABLE_LIMIT && (
        <form onSubmit={createTable} className="flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-4 shadow-[var(--shadow)]">
          <input
            type="number"
            min={1}
            required
            value={tableNumber}
            onChange={(e) => setTableNumber(e.target.value)}
            placeholder="Table number"
            aria-label="New table number"
            className="input-theme w-40 rounded-xl px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={creating || !tableNumber.trim()}
            className="btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> {creating ? "Creating…" : "Create table"}
          </button>
        </form>
      )}

      {error && tables.length > 0 && (
        <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger)]/[0.06] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </div>
      )}

      {visibleTables.length === 0 ? (
        <EmptyBlock
          title="No tables yet"
          hint="Create a table above to get a menu URL for its NFC card and QR code."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {visibleTables.map((t) => (
            <div key={t.id} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow)] transition hover:border-[var(--gold)]">
              <div className="flex items-center justify-between">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--gold)]/15 text-[var(--gold-dim)]">
                  <Table2 className="h-5 w-5" />
                </span>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${t.active ? "bg-[var(--success)]/15 text-[var(--success)]" : "bg-[var(--bg-soft)] text-[var(--text-muted)]"}`}>
                  {t.active ? "Active" : "Inactive"}
                </span>
              </div>
              <p className="mt-4 font-display text-xl font-bold text-[var(--text)]">Table {t.tableNumber}</p>
              <p className="mt-1 truncate font-mono text-xs text-[var(--text-dim)]" title={tableUrl(t.tableNumber)}>
                {tableUrl(t.tableNumber)}
              </p>
              <button
                type="button"
                onClick={(e) => openMenuFor(t, e.currentTarget)}
                className="btn-secondary mt-4 w-full rounded-xl px-3 py-2 text-sm"
              >
                Actions
              </button>
            </div>
          ))}
        </div>
      )}

      {menu && (
        <div
          ref={menuRef}
          role="menu"
          className="fixed z-50 w-52 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-card)] py-1 shadow-2xl"
          style={{ top: menu.top, left: menu.left }}
        >
          <MenuItem icon={Copy} label="Copy URL" onClick={() => copyUrl(menu.table)} />
          <MenuItem icon={ExternalLink} label="Open Menu" onClick={() => openMenu(menu.table)} />
          <MenuItem icon={QrCode} label="Generate QR" onClick={() => showQr(menu.table)} />
        </div>
      )}

      {qr && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setQr(null)}>
          <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[var(--text)]">Table {qr.table.tableNumber} QR</h2>
              <button type="button" onClick={() => setQr(null)} className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-soft)]" aria-label="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex aspect-square items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
              {qr.error ? (
                <p className="px-4 text-center text-sm text-[var(--danger)]">Could not generate the QR code.</p>
              ) : qr.dataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr.dataUrl} alt={`QR code for table ${qr.table.tableNumber}`} className="h-full w-full object-contain" />
              ) : (
                <p className="text-sm text-[var(--text-muted)]">Generating…</p>
              )}
            </div>
            <p className="mt-3 break-all text-center text-xs text-[var(--text-dim)]">{tableUrl(qr.table.tableNumber)}</p>
            <div className="mt-4 flex gap-2">
              <button type="button" disabled={!qr.dataUrl} onClick={downloadQr} className="btn-primary flex-1 rounded-xl px-4 py-2 text-sm disabled:opacity-50">Download</button>
              <button type="button" disabled={!qr.dataUrl} onClick={printQr} className="btn-secondary flex-1 rounded-xl px-4 py-2 text-sm disabled:opacity-50">Print</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon: Icon, label, onClick, danger }: { icon: typeof Copy; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm transition hover:bg-[var(--bg-soft)] ${danger ? "text-[var(--danger)]" : "text-[var(--text)]"}`}
    >
      <Icon className="h-4 w-4 shrink-0" />
      {label}
    </button>
  );
}
