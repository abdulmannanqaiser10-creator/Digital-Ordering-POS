"use client";

import { useEffect, useState } from "react";
import { Printer, Save, RotateCcw } from "lucide-react";
import {
  DEFAULT_PRINTER_SETTINGS,
  loadPrinterSettings,
  savePrinterSettings,
  type PrinterSettings,
} from "@/lib/printerSettings";
import { printOrderReceipt, setReceiptPaperWidth, type ReceiptOrder } from "@/lib/printReceipt";
import { isOrderSoundEnabled, setOrderSoundEnabled } from "@/lib/orderSound";
import { toast } from "@/components/ToastProvider";

const TEST_ORDER: ReceiptOrder = {
  orderNumber: "TEST-000",
  customerName: "Test Print",
  orderType: "DINE_IN",
  total: 500,
  createdAt: new Date(),
  table: { tableNumber: 1 },
  items: [
    { itemName: "Cappuccino", quantity: 1, unitPrice: 350, subtotal: 350 },
    { itemName: "Butter Croissant", quantity: 1, unitPrice: 150, subtotal: 150 },
  ],
};

export function PrinterSettingsPanel() {
  const [settings, setSettings] = useState<PrinterSettings>(DEFAULT_PRINTER_SETTINGS);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSettings({ ...loadPrinterSettings(), soundEnabled: isOrderSoundEnabled() }), 0);
    return () => clearTimeout(t);
  }, []);

  function update<K extends keyof PrinterSettings>(key: K, value: PrinterSettings[K]) {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }

  function onSave() {
    setSaving(true);
    try {
      savePrinterSettings(settings);
      setOrderSoundEnabled(settings.soundEnabled);
      toast.success("Printer settings saved on this device.");
    } finally {
      setSaving(false);
    }
  }

  function onReset() {
    setSettings(DEFAULT_PRINTER_SETTINGS);
    savePrinterSettings(DEFAULT_PRINTER_SETTINGS);
    setOrderSoundEnabled(DEFAULT_PRINTER_SETTINGS.soundEnabled);
    toast.success("Reset to defaults.");
  }

  async function onTestPrint() {
    setTesting(true);
    try {
      // Apply the currently edited paper width so the sample reflects the form.
      setReceiptPaperWidth(settings.paperWidth);
      await printOrderReceipt(
        TEST_ORDER,
        { name: settings.name || "Lexcore Solutions" },
        undefined
      );
    } catch {
      toast.error("Test print failed. Allow pop-ups for the print dialog.");
    } finally {
      // Restore the saved width used by real orders.
      setReceiptPaperWidth(loadPrinterSettings().paperWidth);
      setTesting(false);
    }
  }

  const hardwareNote =
    settings.connection === "browser"
      ? "Browser printing opens the normal print dialog. Choose your thermal printer there, or enable silent/background printing in the browser for that printer."
      : "USB and network/IP printing are stored for reference but cannot be driven directly from the browser. They require a local print bridge (desktop agent or socket service) that is not part of this web app — use Browser printing until such a bridge is added.";

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-[var(--bg-card)] p-5 shadow-[var(--shadow)]">
      <div className="mb-4 flex items-center gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--gold)]/15 text-[var(--gold-dim)]">
          <Printer className="h-5 w-5" />
        </span>
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--text)]">Printer Settings</h2>
          <p className="text-xs text-[var(--text-muted)]">Configure receipt and kitchen printing for this device.</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Printer name">
          <input value={settings.name} onChange={(e) => update("name", e.target.value)} className="input-theme w-full rounded-xl px-3 py-2 text-sm" />
        </Field>
        <Field label="Printer type">
          <select value={settings.role} onChange={(e) => update("role", e.target.value as PrinterSettings["role"])} className="input-theme w-full rounded-xl px-3 py-2 text-sm">
            <option value="receipt">Receipt printer</option>
            <option value="kitchen">Kitchen printer</option>
            <option value="both">Both</option>
          </select>
        </Field>
        <Field label="Connection method">
          <select value={settings.connection} onChange={(e) => update("connection", e.target.value as PrinterSettings["connection"])} className="input-theme w-full rounded-xl px-3 py-2 text-sm">
            <option value="browser">Browser printing</option>
            <option value="usb">USB</option>
            <option value="network">Network / IP</option>
          </select>
        </Field>
        <Field label="Paper width">
          <select value={String(settings.paperWidth)} onChange={(e) => update("paperWidth", Number(e.target.value) === 80 ? 80 : 58)} className="input-theme w-full rounded-xl px-3 py-2 text-sm">
            <option value="58">58 mm</option>
            <option value="80">80 mm</option>
          </select>
        </Field>
        {settings.connection !== "browser" && (
          <Field label="Printer address / IP">
            <input value={settings.address} onChange={(e) => update("address", e.target.value)} placeholder="192.168.1.50" className="input-theme w-full rounded-xl px-3 py-2 text-sm" />
          </Field>
        )}
        {settings.connection !== "browser" && (
          <Field label="Port">
            <input value={settings.port} onChange={(e) => update("port", e.target.value)} placeholder="9100" className="input-theme w-full rounded-xl px-3 py-2 text-sm" />
          </Field>
        )}
        <Field label="Copies">
          <input type="number" min={1} max={5} value={settings.copies} onChange={(e) => update("copies", Math.max(1, Math.min(5, Number(e.target.value) || 1)))} className="input-theme w-full rounded-xl px-3 py-2 text-sm" />
        </Field>
      </div>

      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2">
        <Toggle checked={settings.autoPrintReceipt} onChange={(v) => update("autoPrintReceipt", v)} label="Auto-print customer receipt" />
        <Toggle checked={settings.autoPrintKitchen} onChange={(v) => update("autoPrintKitchen", v)} label="Auto-print kitchen ticket" />
        <Toggle checked={settings.soundEnabled} onChange={(v) => update("soundEnabled", v)} label="Voice alert on every new order" />
      </div>

      <p className="mt-4 rounded-xl border border-[var(--gold)]/30 bg-[var(--gold)]/10 px-4 py-3 text-sm text-[var(--text-muted)]">{hardwareNote}</p>

      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" disabled={saving} onClick={onSave} className="btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm disabled:opacity-60">
          <Save className="h-4 w-4" /> Save Settings
        </button>
        <button type="button" disabled={testing} onClick={() => void onTestPrint()} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm disabled:opacity-60">
          <Printer className="h-4 w-4" /> {testing ? "Printing…" : "Test Print"}
        </button>
        <button type="button" onClick={onReset} className="btn-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm">
          <RotateCcw className="h-4 w-4" /> Reset
        </button>
      </div>
      <p className="mt-2 text-xs text-[var(--text-dim)]">Settings are stored locally in this browser, so each workstation configures its own printer.</p>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1.5 block text-[var(--text-muted)]">{label}</span>
      {children}
    </label>
  );
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-[var(--text)]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--gold)]" />
      {label}
    </label>
  );
}
