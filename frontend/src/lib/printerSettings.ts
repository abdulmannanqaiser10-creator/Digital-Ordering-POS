import { getReceiptPaperWidth, setReceiptPaperWidth, type ReceiptPaperWidth } from "@/lib/printReceipt";

export type PrinterRole = "receipt" | "kitchen" | "both";
export type PrinterConnection = "browser" | "usb" | "network";

export type PrinterSettings = {
  name: string;
  role: PrinterRole;
  connection: PrinterConnection;
  address: string;
  port: string;
  paperWidth: ReceiptPaperWidth;
  printColumns: number;
  copies: number;
  autoPrintReceipt: boolean;
  autoPrintKitchen: boolean;
  mockPrinter: boolean;
  soundEnabled: boolean;
};

const STORAGE_KEY = "lex-printer-settings";
const LEGACY_STORAGE_KEY = "4am-printer-settings";

export const DEFAULT_PRINTER_SETTINGS: PrinterSettings = {
  name: "Counter receipt printer",
  role: "receipt",
  connection: "browser",
  address: "",
  port: "9100",
  paperWidth: 58,
  printColumns: 40,
  copies: 1,
  autoPrintReceipt: false,
  autoPrintKitchen: false,
  mockPrinter: false,
  soundEnabled: true,
};

export function loadPrinterSettings(): PrinterSettings {
  if (typeof window === "undefined") return { ...DEFAULT_PRINTER_SETTINGS };
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<PrinterSettings>) : {};
    const paperWidth = parsed.paperWidth === 80 ? 80 : getReceiptPaperWidth();
    return {
      ...DEFAULT_PRINTER_SETTINGS,
      ...parsed,
      paperWidth,
      printColumns: Number(parsed.printColumns) > 0 ? Number(parsed.printColumns) : 40,
      copies: Math.max(1, Math.min(5, Number(parsed.copies) || 1)),
    };
  } catch {
    return { ...DEFAULT_PRINTER_SETTINGS, paperWidth: getReceiptPaperWidth() };
  }
}

export function savePrinterSettings(settings: PrinterSettings) {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  setReceiptPaperWidth(settings.paperWidth);
}

export function canSilentPrint(settings: PrinterSettings) {
  return settings.connection === "browser";
}
