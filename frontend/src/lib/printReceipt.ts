import { customerDisplayName, isWalkinCustomer } from "@/lib/utils";
import { formatPakistanDateTime } from "@/lib/timezone";

export const GST_RATE = 0.15;

export type ReceiptItem = {
  itemName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
};

export type ReceiptOrder = {
  orderNumber: string;
  customerName: string;
  orderType?: string;
  total: number;
  /** Rupee discount already folded into `total` when the order was priced. */
  discountTotal?: number;
  /** Loyalty points spent to earn discountTotal. */
  rewardPoints?: number | null;
  /** Snapshot of the redeemed reward name. */
  rewardName?: string | null;
  /** Staff member assigned to this order at print time, printed as the waiter name. */
  servedByName?: string | null;
  createdAt: string | Date;
  specialRequest?: string | null;
  table?: { tableNumber: number } | null;
  items: ReceiptItem[];
};

export type ReceiptRestaurant = {
  name: string;
  phone?: string | null;
  address?: string | null;
};

export type BillingOptions = {
  /** Flat discount in Rs. Applied before GST. */
  discountAmount?: number;
  /** Percent discount 0–100. Applied before GST if discountAmount is not set. */
  discountPercent?: number;
};

export type BillingTotals = {
  subtotal: number;
  discountAmount: number;
  discountPercent: number;
  taxableAmount: number;
  gstAmount: number;
  /** Tax as a whole percent of `taxableAmount` — 15 for our bills, 10 for guest-menu orders. */
  gstPercent: number;
  /** True when the stored `total` already contained the tax (guest / digital-menu orders). */
  taxInclusive: boolean;
  grandTotal: number;
  /** Loyalty points spent, printed on the bill when a reward was redeemed. */
  rewardPoints: number;
  rewardName: string | null;
};

/**
 * Subtotal → optional discount (Rs or %) → tax on the discounted amount → grand total.
 * One implementation for the order summary, the print preview and the printed bill, so
 * the three can never disagree.
 */
export function calcBillingTotals(
  subtotal: number,
  options?: BillingOptions,
  stored?: {
    total?: number;
    discountTotal?: number;
    rewardPoints?: number | null;
    rewardName?: string | null;
  }
): BillingTotals {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const discountPercent = Math.min(
    100,
    Math.max(0, Number(options?.discountPercent) || 0)
  );
  const fromPercent =
    discountPercent > 0 ? Math.round((safeSubtotal * discountPercent) / 100) : 0;
  const explicitAmount = Math.max(0, Number(options?.discountAmount) || 0);
  const manualDiscount = Math.min(
    explicitAmount > 0 ? explicitAmount : fromPercent,
    safeSubtotal
  );
  // A reward already taken off the charged price is part of this bill's discount.
  const storedDiscount = Math.min(
    Math.max(0, Number(stored?.discountTotal) || 0),
    safeSubtotal
  );
  const discountAmount = Math.min(storedDiscount + manualDiscount, safeSubtotal);
  const taxableAmount = Math.max(0, safeSubtotal - discountAmount);
  // `Order.total` means two different things depending on who wrote the order:
  //  • guest / digital-menu orders store the amount already QUOTED to the guest —
  //    `subtotal − discount + tax` (that app charges its own 10% sales tax);
  //  • walking-customer orders created here store the pre-tax `subtotal − discount`.
  // So read the tax off the stored total first (charged − what it should have been
  // before tax), and only when the stored total carries no tax fall back to our GST
  // rate. This keeps the bill equal to the charged amount while never printing Rs. 0.
  const storedBase = Math.max(0, safeSubtotal - storedDiscount);
  const chargedTotal = Math.max(0, Math.round(Number(stored?.total) || 0));
  const embeddedTax = Math.max(0, chargedTotal - storedBase);
  const taxRate = embeddedTax > 0 && storedBase > 0 ? embeddedTax / storedBase : GST_RATE;
  // Reproduce the stored bill exactly while the taxable base is untouched; re-apply the
  // same rate when the cashier takes an extra discount at print time.
  const gstAmount =
    embeddedTax > 0 && manualDiscount === 0
      ? embeddedTax
      : Math.round(taxableAmount * taxRate);
  const grandTotal = taxableAmount + gstAmount;
  return {
    subtotal: safeSubtotal,
    discountAmount,
    discountPercent,
    taxableAmount,
    gstAmount,
    gstPercent:
      taxableAmount > 0 ? Math.round((gstAmount / taxableAmount) * 100) : Math.round(taxRate * 100),
    taxInclusive: embeddedTax > 0,
    grandTotal,
    rewardPoints: Math.max(0, Math.round(Number(stored?.rewardPoints) || 0)),
    rewardName: stored?.rewardName?.trim() || null,
  };
}

function orderSubtotal(order: ReceiptOrder): number {
  const fromItems = order.items.reduce((sum, item) => sum + item.subtotal, 0);
  return fromItems > 0 ? fromItems : Math.max(0, Number(order.total) || 0);
}

/**
 * Receipt footer attribution — text only, centered on the slip.
 */

export type ReceiptPaperWidth = 58 | 80;

const PAPER_STORAGE_KEY = "lex-receipt-paper-mm";
const LEGACY_PAPER_STORAGE_KEY = "4am-receipt-paper-mm";

export function getReceiptPaperWidth(): ReceiptPaperWidth {
  if (typeof window === "undefined") return 58;
  try {
    const raw =
      localStorage.getItem(PAPER_STORAGE_KEY) ?? localStorage.getItem(LEGACY_PAPER_STORAGE_KEY);
    if (raw === "80") return 80;
  } catch {
    /* ignore */
  }
  return 58;
}

export function setReceiptPaperWidth(width: ReceiptPaperWidth): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PAPER_STORAGE_KEY, String(width));
  } catch {
    /* ignore */
  }
}

/** Compact money for narrow thermal columns (no thin-space padding). */
function formatReceiptMoney(amount: number): string {
  return `Rs.${new Intl.NumberFormat("en-PK").format(Math.round(amount))}`;
}

/**
 * Thermal printable widths are narrower than the roll label:
 * 58mm roll → ~45–48mm safe zone
 * 80mm roll → ~64–68mm safe zone (drivers often eat left/right margins)
 * Keep content left-aligned so a driver left inset does not push prices off the right edge.
 */
function receiptStyle(paperMm: ReceiptPaperWidth): string {
  const contentMm = paperMm === 80 ? 64 : 46;
  const pageMm = paperMm;
  const padLeft = paperMm === 80 ? "1.5mm" : "1mm";
  const padRight = paperMm === 80 ? "3.5mm" : "1.5mm";
  const nameSize = paperMm === 80 ? "15px" : "13px";
  const subSize = paperMm === 80 ? "10px" : "9px";
  const itemSize = paperMm === 80 ? "11px" : "10px";
  const totalsGrand = paperMm === 80 ? "14px" : "13px";
  const logoMm = paperMm === 80 ? "14mm" : "11mm";
  const lxSize = paperMm === 80 ? "8px" : "7px";

  return `
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; color-adjust: exact; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body {
      font-family: Arial, Helvetica, "Liberation Sans", sans-serif;
      color: #000;
      font-size: 12px;
      font-weight: 700;
      line-height: 1.35;
      width: ${contentMm}mm;
      max-width: ${contentMm}mm;
      margin: 0;
    }
    .receipt {
      width: ${contentMm}mm;
      max-width: ${contentMm}mm;
      padding: 1.5mm ${padRight} 2mm ${padLeft};
      color: #000;
    }
    .center { text-align: center; }
    .logo {
      display: block;
      width: ${logoMm};
      height: ${logoMm};
      margin: 0 auto 1mm;
      object-fit: contain;
      /* Force a darker thermal imprint from soft / grey logos */
      filter: grayscale(1) contrast(2.2) brightness(0.55);
    }
    .r-name { font-size: ${nameSize}; font-weight: 900; letter-spacing: 0.03em; margin: 0; text-align: center; overflow-wrap: anywhere; color: #000; }
    .r-sub { font-size: ${subSize}; font-weight: 700; letter-spacing: 0; margin: 0.4mm 0 0; text-align: center; overflow-wrap: anywhere; color: #000; }
    hr.dash { border: 0; border-top: 1.5px dashed #000; margin: 1.2mm 0; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .kv td { padding: 0.3mm 0; font-size: ${itemSize}; font-weight: 700; vertical-align: top; color: #000; }
    .kv td.k { width: 32%; color: #000; padding-right: 1mm; font-weight: 700; }
    .kv td.v { width: 68%; text-align: right; font-weight: 800; overflow-wrap: anywhere; word-break: break-word; color: #000; }
    .items { font-size: ${itemSize}; color: #000; }
    .items th { font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: 0; padding: 0 0 0.6mm; border-bottom: 1.5px solid #000; text-align: left; color: #000; }
    .items td { padding: 0.55mm 0; vertical-align: top; font-weight: 700; color: #000; }
    .items .n { text-align: right; white-space: nowrap; padding-left: 1mm; font-variant-numeric: tabular-nums; font-weight: 800; }
    .items .item { width: 50%; padding-right: 1mm; overflow-wrap: anywhere; word-break: break-word; }
    .items .qty { width: 12%; }
    .items .amt { width: 38%; }
    .items .unit { display: block; font-size: 8px; font-weight: 700; color: #000; margin-top: 0.2mm; }
    .totals { font-size: ${itemSize}; color: #000; }
    .totals td { padding: 0.4mm 0; color: #000; }
    .totals td.l { width: 48%; overflow-wrap: anywhere; font-weight: 700; }
    .totals td.r { width: 52%; text-align: right; font-weight: 900; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .totals tr.grand td { font-size: ${totalsGrand}; font-weight: 900; padding-top: 0.8mm; border-top: 1.5px solid #000; }
    .note { font-size: 9px; font-weight: 700; margin-top: 1mm; word-break: break-word; color: #000; }
    .note b { text-transform: uppercase; }
    .thanks { font-size: 11px; font-weight: 900; letter-spacing: 0.06em; margin: 1.8mm 0 0; text-align: center; color: #000; }
    .lx { margin-top: 3.5mm; text-align: center; }
    .lx-text { font-size: ${lxSize}; font-weight: 800; letter-spacing: 0.05em; margin: 0; text-align: center; overflow-wrap: anywhere; color: #000; }
    .lx-text strong { font-weight: 900; }
    .feed { height: 0; }
    .kot-banner { font-size: ${paperMm === 80 ? "19px" : "16px"}; font-weight: 900; letter-spacing: 0.12em; margin: 1mm 0 0; color: #000; }
    .kot-copy { font-size: 9px; font-weight: 800; letter-spacing: 0.08em; margin: 0.4mm 0 0; color: #000; }
    .kot-line { display: flex; align-items: flex-start; gap: 1.5mm; padding: 0.8mm 0; border-bottom: 1.5px dashed #000; font-size: ${paperMm === 80 ? "14px" : "12px"}; font-weight: 800; color: #000; }
    .kot-qty { min-width: 8mm; font-size: ${paperMm === 80 ? "17px" : "14px"}; font-weight: 900; line-height: 1.1; }
    .kot-name { flex: 1; overflow-wrap: anywhere; word-break: break-word; }

    @media screen {
      body { background: #eceff3; padding: 16px 0; width: ${contentMm}mm; margin: 0 auto; }
      .receipt { background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.18); }
      .logo { filter: none; }
    }
    @page { size: ${pageMm}mm auto; margin: 0; }
    @media print {
      html, body {
        width: ${contentMm}mm !important;
        max-width: ${contentMm}mm !important;
        margin: 0 !important;
        padding: 0 !important;
        background: #fff !important;
        color: #000 !important;
      }
      .receipt {
        width: ${contentMm}mm !important;
        max-width: ${contentMm}mm !important;
        padding: 1.5mm ${padRight} 2mm ${padLeft} !important;
        margin: 0 !important;
        box-shadow: none !important;
        color: #000 !important;
      }
      .feed { display: block; height: 2mm; }
    }
  `;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDateTime(value: string | Date): string {
  return formatPakistanDateTime(value);
}

/** Build printable HTML from existing order totals (no recalculation). */
export function buildReceiptHtml(
  order: ReceiptOrder,
  restaurant?: ReceiptRestaurant,
  logoSrc?: string | null,
  billingOptions?: BillingOptions,
  paperMm: ReceiptPaperWidth = 58
): string {
  const billing = calcBillingTotals(orderSubtotal(order), billingOptions, order);
  const typeLabel =
    order.orderType === "TAKE_AWAY"
      ? "Take Away"
      : order.orderType === "DINE_IN"
        ? "Dine In"
        : order.orderType || "";

  const isWalking = isWalkinCustomer(order.customerName);
  const tableLabel =
    !isWalking && order.table ? `Table ${order.table.tableNumber}` : null;

  const logo = logoSrc
    ? `<img class="logo" src="${logoSrc}" alt="" />`
    : "";

  const rows = order.items
    .map(
      (i) => `<tr>
        <td class="item">${escapeHtml(i.itemName)}<span class="unit">@ ${formatReceiptMoney(i.unitPrice)}</span></td>
        <td class="n qty">${i.quantity}</td>
        <td class="n amt">${formatReceiptMoney(i.subtotal)}</td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Receipt ${escapeHtml(order.orderNumber)}</title>
  <style>${receiptStyle(paperMm)}</style>
</head>
<body>
  <div class="receipt">
    ${logo}
    <p class="r-name">${escapeHtml(restaurant?.name || "Restaurant")}</p>
    ${
      restaurant?.address
        ? `<p class="r-sub">${escapeHtml(restaurant.address)}</p>`
        : ""
    }
    ${
      restaurant?.phone
        ? `<p class="r-sub">Tel: ${escapeHtml(restaurant.phone)}</p>`
        : ""
    }

    <hr class="dash" />

    <table class="kv">
      <tr><td class="k">Receipt</td><td class="v">${escapeHtml(order.orderNumber)}</td></tr>
      <tr><td class="k">Date</td><td class="v">${escapeHtml(formatDateTime(order.createdAt))}</td></tr>
      <tr><td class="k">Customer</td><td class="v">${escapeHtml(customerDisplayName(order.customerName))}</td></tr>
      ${
        order.servedByName
          ? `<tr><td class="k">Waiter Name</td><td class="v">${escapeHtml(order.servedByName)}</td></tr>`
          : ""
      }
      ${typeLabel ? `<tr><td class="k">Type</td><td class="v">${escapeHtml(typeLabel)}</td></tr>` : ""}
      ${tableLabel ? `<tr><td class="k">Table</td><td class="v">${escapeHtml(tableLabel)}</td></tr>` : ""}
    </table>

    <hr class="dash" />

    <table class="items">
      <thead>
        <tr>
          <th class="item">Item</th>
          <th class="n qty">Qty</th>
          <th class="n amt">Amt</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>

    <hr class="dash" />

    <table class="totals">
      <tr><td class="l">Subtotal</td><td class="r">${formatReceiptMoney(billing.subtotal)}</td></tr>
      ${
        billing.discountAmount > 0
          ? `<tr><td class="l">${
              billing.rewardName ? escapeHtml(billing.rewardName) : "Discount"
            }${
              billing.discountPercent > 0 ? ` (${billing.discountPercent}%)` : ""
            }</td><td class="r">-${formatReceiptMoney(billing.discountAmount)}</td></tr>`
          : ""
      }
      ${
        billing.rewardPoints > 0
          ? `<tr><td class="l">Points redeemed</td><td class="r">${billing.rewardPoints} pts</td></tr>`
          : ""
      }
      <tr><td class="l">GST ${billing.gstPercent}%</td><td class="r">${formatReceiptMoney(billing.gstAmount)}</td></tr>
      <tr class="grand"><td class="l">TOTAL</td><td class="r">${formatReceiptMoney(billing.grandTotal)}</td></tr>
    </table>

    ${
      order.specialRequest
        ? `<div class="note"><b>Note:</b> ${escapeHtml(order.specialRequest)}</div>`
        : ""
    }

    <p class="thanks">THANK YOU</p>

    <div class="lx">
      <p class="lx-text">POWERED BY <strong>CAFE FOODIZO</strong></p>
    </div>

    <div class="feed"></div>
  </div>
</body>
</html>`;
}

/** Kitchen ticket: items and quantities only, no prices. */
export function buildKotHtml(
  order: ReceiptOrder,
  restaurant?: ReceiptRestaurant,
  paperMm: ReceiptPaperWidth = 58
): string {
  const typeLabel =
    order.orderType === "TAKE_AWAY"
      ? "Take Away"
      : order.orderType === "DINE_IN"
        ? "Dine In"
        : order.orderType || "";

  const isWalking = isWalkinCustomer(order.customerName);
  const tableLabel =
    !isWalking && order.table ? `Table ${order.table.tableNumber}` : null;

  const lines = order.items
    .map(
      (i) => `<div class="kot-line">
        <span class="kot-qty">${i.quantity}×</span>
        <span class="kot-name">${escapeHtml(i.itemName)}</span>
      </div>`
    )
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>KOT ${escapeHtml(order.orderNumber)}</title>
  <style>${receiptStyle(paperMm)}</style>
</head>
<body>
  <div class="receipt">
    <p class="r-name">${escapeHtml(restaurant?.name || "Restaurant")}</p>
    <p class="kot-banner center">KOT</p>
    <p class="kot-copy center">KITCHEN ORDER TICKET</p>

    <hr class="dash" />

    <table class="kv">
      <tr><td class="k">KOT No</td><td class="v">${escapeHtml(order.orderNumber)}</td></tr>
      <tr><td class="k">Date</td><td class="v">${escapeHtml(formatDateTime(order.createdAt))}</td></tr>
      ${typeLabel ? `<tr><td class="k">Type</td><td class="v">${escapeHtml(typeLabel)}</td></tr>` : ""}
      ${tableLabel ? `<tr><td class="k">Table</td><td class="v">${escapeHtml(tableLabel)}</td></tr>` : ""}
      <tr><td class="k">Customer</td><td class="v">${escapeHtml(customerDisplayName(order.customerName))}</td></tr>
    </table>

    <hr class="dash" />

    ${lines}

    ${
      order.specialRequest
        ? `<div class="note"><b>Note:</b> ${escapeHtml(order.specialRequest)}</div>`
        : ""
    }

    <div class="feed"></div>
  </div>
</body>
</html>`;
}

/**
 * Inline the Cafe Foodizo logo as a data URI. A data URI guarantees the print window
 * never shows a missing-image box, and it loads synchronously enough that the
 * logo is always present on the printed receipt.
 */
let logoPromise: Promise<string | null> | null = null;

function loadLogoDataUri(): Promise<string | null> {
  if (logoPromise) return logoPromise;

  logoPromise = (async () => {
    if (typeof window === "undefined") return null;
    try {
      const res = await fetch("/logo.png", { cache: "force-cache" });
      if (!res.ok) return null;
      const blob = await res.blob();
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  })();

  return logoPromise;
}

/** Wait until every image in the document has settled, so nothing prints blank. */
function waitForImages(doc: Document, timeoutMs = 3000): Promise<void> {
  const images = Array.from(doc.images);
  const pending = images.filter((img) => !img.complete);
  if (pending.length === 0) return Promise.resolve();

  return new Promise<void>((resolve) => {
    let settled = 0;
    const done = () => {
      settled += 1;
      if (settled >= pending.length) resolve();
    };
    pending.forEach((img) => {
      img.addEventListener("load", done, { once: true });
      img.addEventListener("error", done, { once: true });
    });
    setTimeout(resolve, timeoutMs);
  });
}

/**
 * Print one HTML document and resolve after the dialog closes, so the next
 * slip can open without the browser dropping it.
 */
function printHtmlDocument(html: string): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();

  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.style.position = "fixed";
    frame.style.right = "0";
    frame.style.bottom = "0";
    frame.style.width = "0";
    frame.style.height = "0";
    frame.style.border = "0";
    document.body.appendChild(frame);

    const win = frame.contentWindow;
    const doc = frame.contentDocument || win?.document;
    if (!doc || !win) {
      frame.remove();
      const popup = window.open("", "_blank", "noopener,noreferrer,width=400,height=600");
      if (!popup) {
        resolve();
        return;
      }
      popup.document.open();
      popup.document.write(html);
      popup.document.close();
      const finishPopup = () => {
        popup.close();
        resolve();
      };
      popup.addEventListener("afterprint", () => setTimeout(finishPopup, 250), { once: true });
      void waitForImages(popup.document).then(() => {
        popup.focus();
        popup.print();
      });
      return;
    }

    doc.open();
    doc.write(html);
    doc.close();

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      setTimeout(() => frame.remove(), 200);
      resolve();
    };

    let started = false;
    const runPrint = async () => {
      if (started) return;
      started = true;
      try {
        await waitForImages(doc);
        win.addEventListener("afterprint", () => setTimeout(finish, 250), { once: true });
        win.focus();
        win.print();
        // If the dialog never reports afterprint, still release the caller.
        setTimeout(finish, 90000);
      } catch {
        finish();
      }
    };

    frame.onload = () => void runPrint();
    // iframe onload is unreliable for document.write; the timeout is the
    // guarantee that the dialog always opens.
    setTimeout(() => void runPrint(), 400);
  });
}

/**
 * Print the customer bill first, then the kitchen ticket immediately after.
 * Browser print only — never creates orders, never calls APIs, never syncs to other systems.
 */
export async function printOrderReceipt(
  order: ReceiptOrder,
  restaurant?: ReceiptRestaurant,
  billingOptions?: BillingOptions
): Promise<void> {
  if (typeof window === "undefined") return;

  const paperMm = getReceiptPaperWidth();
  // Resolve the logo before the first dialog opens so the KOT is not delayed by a fetch.
  const logo = await loadLogoDataUri();
  await printHtmlDocument(buildReceiptHtml(order, restaurant, logo, billingOptions, paperMm));
  await printHtmlDocument(buildKotHtml(order, restaurant, paperMm));
}

/** Kitchen Order Ticket only — items and quantities, no prices. No API / no order create. */
export async function printKotReceipt(
  order: ReceiptOrder,
  restaurant?: ReceiptRestaurant
): Promise<void> {
  if (typeof window === "undefined") return;
  await printHtmlDocument(buildKotHtml(order, restaurant, getReceiptPaperWidth()));
}

/** Customer bill only, using the totals already stored on the order. No API / no order create. */
export async function printCustomerBill(
  order: ReceiptOrder,
  restaurant?: ReceiptRestaurant,
  billingOptions?: BillingOptions
): Promise<void> {
  if (typeof window === "undefined") return;
  const paperMm = getReceiptPaperWidth();
  const logo = await loadLogoDataUri();
  await printHtmlDocument(buildReceiptHtml(order, restaurant, logo, billingOptions, paperMm));
}

export type ReservationReceipt = {
  id: string;
  customerName: string;
  customerPhone: string;
  reservedAt: string | Date;
  totalAmount: number;
  advancePayment: number;
  remainingPayment: number;
  items: ReceiptItem[];
};

export function buildReservationReceiptHtml(
  reservation: ReservationReceipt,
  restaurant?: ReceiptRestaurant,
  logoSrc?: string | null,
  paperMm: ReceiptPaperWidth = 58
): string {
  const brand = restaurant?.name?.trim() || "Cafe Foodizo";
  const logo = logoSrc ? `<img class="logo" src="${logoSrc}" alt="" />` : "";
  const rows = reservation.items
    .map(
      (i) => `<tr>
        <td class="item">${escapeHtml(i.itemName)}<span class="unit">@ ${formatReceiptMoney(i.unitPrice)}</span></td>
        <td class="n qty">${i.quantity}</td>
        <td class="n amt">${formatReceiptMoney(i.subtotal)}</td>
      </tr>`
    )
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Reservation ${escapeHtml(reservation.id.slice(-8).toUpperCase())}</title>
  <style>${receiptStyle(paperMm)}</style>
</head>
<body>
  <div class="receipt">
    ${logo}
    <p class="r-name">${escapeHtml(brand)}</p>
    <p class="r-sub">WE COOK WITH PASSION · RESERVATION</p>
    <hr class="dash" />
    <table class="kv">
      <tr><td class="k">Guest</td><td class="v">${escapeHtml(reservation.customerName)}</td></tr>
      <tr><td class="k">Phone</td><td class="v">${escapeHtml(reservation.customerPhone)}</td></tr>
      <tr><td class="k">Reserved</td><td class="v">${escapeHtml(formatDateTime(reservation.reservedAt))}</td></tr>
      ${restaurant?.phone ? `<tr><td class="k">Cafe</td><td class="v">${escapeHtml(restaurant.phone)}</td></tr>` : ""}
      ${restaurant?.address ? `<tr><td class="k">Addr</td><td class="v">${escapeHtml(restaurant.address)}</td></tr>` : ""}
    </table>
    <hr class="dash" />
    <table class="items">
      <thead><tr><th>Item</th><th class="n qty">Qty</th><th class="n amt">Amt</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <hr class="dash" />
    <table class="totals">
      <tr><td class="l">TOTAL</td><td class="r">${formatReceiptMoney(reservation.totalAmount)}</td></tr>
      <tr><td class="l">Advance paid</td><td class="r">${formatReceiptMoney(reservation.advancePayment)}</td></tr>
      <tr class="grand"><td class="l">REMAINING</td><td class="r">${formatReceiptMoney(reservation.remainingPayment)}</td></tr>
    </table>
    <p class="thanks">THANK YOU</p>
    <div class="lx"><p class="lx-text">POWERED BY <strong>CAFE FOODIZO</strong></p></div>
    <div class="feed"></div>
  </div>
</body>
</html>`;
}

export async function printReservationReceipt(
  reservation: ReservationReceipt,
  restaurant?: ReceiptRestaurant
): Promise<void> {
  if (typeof window === "undefined") return;
  const paperMm = getReceiptPaperWidth();
  const logo = await loadLogoDataUri();
  await printHtmlDocument(
    buildReservationReceiptHtml(reservation, restaurant, logo, paperMm)
  );
}

export type ReservationKot = {
  id: string;
  orderNumber?: string | null;
  customerName: string;
  reservedAt: string | Date;
  roomName?: string | null;
  notes?: string | null;
  items: { itemName: string; quantity: number }[];
};

export function buildReservationKotHtml(
  reservation: ReservationKot,
  restaurant?: ReceiptRestaurant,
  paperMm: ReceiptPaperWidth = 80
): string {
  const brand = restaurant?.name?.trim() || "Cafe Foodizo";
  const billNo =
    reservation.orderNumber?.trim() ||
    `RSV-${reservation.id.slice(-8).toUpperCase()}`;
  const lines = reservation.items
    .map(
      (i) => `<div class="kot-line">
        <span class="kot-qty">${i.quantity}×</span>
        <span class="kot-name">${escapeHtml(i.itemName)}</span>
      </div>`
    )
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>KOT ${escapeHtml(billNo)}</title>
  <style>${receiptStyle(paperMm)}</style>
</head>
<body>
  <div class="receipt">
    <p class="r-name">${escapeHtml(brand)}</p>
    <p class="kot-banner center">KOT</p>
    <p class="kot-copy center">RESERVATION · KITCHEN</p>
    <hr class="dash" />
    <table class="kv">
      <tr><td class="k">Order</td><td class="v">${escapeHtml(billNo)}</td></tr>
      <tr><td class="k">When</td><td class="v">${escapeHtml(formatDateTime(reservation.reservedAt))}</td></tr>
      ${reservation.roomName ? `<tr><td class="k">Room</td><td class="v">${escapeHtml(reservation.roomName)}</td></tr>` : ""}
      <tr><td class="k">Guest</td><td class="v">${escapeHtml(reservation.customerName)}</td></tr>
    </table>
    <hr class="dash" />
    ${lines}
    ${reservation.notes ? `<hr class="dash" /><p class="note"><strong>Note:</strong> ${escapeHtml(reservation.notes)}</p>` : ""}
    <div class="feed"></div>
  </div>
</body>
</html>`;
}

export async function printReservationKot(
  reservation: ReservationKot,
  restaurant?: ReceiptRestaurant
): Promise<void> {
  if (typeof window === "undefined") return;
  const paperMm: ReceiptPaperWidth = 80;
  await printHtmlDocument(buildReservationKotHtml(reservation, restaurant, paperMm));
}

export type ReservationFinalBill = {
  id: string;
  orderNumber?: string | null;
  customerName: string;
  customerPhone: string;
  reservedAt: string | Date;
  roomName?: string | null;
  roomPrice: number;
  foodTotal: number;
  totalAmount: number;
  advancePayment: number;
  remainingPayment: number;
  status: string;
  paymentHistory?: string | null;
  notes?: string | null;
  items: ReceiptItem[];
};

function parseBillPaymentHistory(raw: string | null | undefined): { amount: number; method: string; at: string }[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (row): row is { amount: number; method: string; at: string } =>
          typeof row === "object" &&
          row !== null &&
          typeof (row as { amount: unknown }).amount === "number"
      )
      .map((row) => ({
        amount: row.amount,
        method: String((row as { method?: string }).method || "CASH"),
        at: String((row as { at?: string }).at || ""),
      }));
  } catch {
    return [];
  }
}

export function buildReservationFinalBillHtml(
  reservation: ReservationFinalBill,
  restaurant?: ReceiptRestaurant,
  logoSrc?: string | null,
  paperMm: ReceiptPaperWidth = 80
): string {
  const brand = restaurant?.name?.trim() || "Cafe Foodizo";
  const logo = logoSrc ? `<img class="logo" src="${logoSrc}" alt="" />` : "";
  const billNo =
    reservation.orderNumber?.trim() ||
    `RSV-${reservation.id.slice(-8).toUpperCase()}`;

  const rows = reservation.items
    .map(
      (i) => `<tr>
        <td class="item">${escapeHtml(i.itemName)}</td>
        <td class="n qty">${i.quantity}</td>
        <td class="n rate">${formatReceiptMoney(i.unitPrice)}</td>
        <td class="n amt">${formatReceiptMoney(i.subtotal)}</td>
      </tr>`
    )
    .join("");

  const history = parseBillPaymentHistory(reservation.paymentHistory);
  const historyRows = history
    .map(
      (h) =>
        `<tr><td class="l">${escapeHtml(h.method)} · ${escapeHtml(formatDateTime(h.at))}</td><td class="r">${formatReceiptMoney(h.amount)}</td></tr>`
    )
    .join("");
  const paymentMethods = [...new Set(history.map((entry) => entry.method))].join(", ");
  const paymentStatus =
    reservation.status === "CANCELLED"
      ? "Cancelled"
      : reservation.remainingPayment <= 0.001
        ? "Paid"
        : reservation.advancePayment > 0
          ? "Partially Paid"
          : "Unpaid";

  const foodTotal =
    reservation.foodTotal > 0
      ? reservation.foodTotal
      : reservation.items.reduce((s, i) => s + i.subtotal, 0);

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Bill ${escapeHtml(billNo)}</title>
  <style>
    ${receiptStyle(paperMm)}
    @page { size: auto; margin: 8mm; }
    .items .item { width: 40%; }
    .items .qty { width: 10%; }
    .items .rate { width: 25%; }
    .items .amt { width: 25%; }
    @media print and (min-width: 100mm) {
      html, body { width: 100% !important; max-width: none !important; margin: 0 !important; }
      body { font-size: 13px !important; line-height: 1.45 !important; }
      .receipt { width: 100% !important; max-width: none !important; padding: 0 2mm !important; }
      .r-name { font-size: 24px !important; }
      .r-sub { font-size: 12px !important; }
      .items, .totals, .kv td { font-size: 12px !important; }
      .items th { font-size: 10px !important; }
      .thanks { font-size: 14px !important; }
    }
  </style>
</head>
<body>
  <div class="receipt">
    ${logo}
    <p class="r-name">${escapeHtml(brand)}</p>
    <p class="r-sub">WE COOK WITH PASSION</p>
    <hr class="dash" />
    <table class="kv">
      <tr><td class="k">Bill</td><td class="v">${escapeHtml(billNo)}</td></tr>
      <tr><td class="k">Bill date</td><td class="v">${escapeHtml(formatDateTime(new Date()))}</td></tr>
      <tr><td class="k">Guest</td><td class="v">${escapeHtml(reservation.customerName)}</td></tr>
      <tr><td class="k">Phone</td><td class="v">${escapeHtml(reservation.customerPhone)}</td></tr>
      <tr><td class="k">Reserved</td><td class="v">${escapeHtml(formatDateTime(reservation.reservedAt))}</td></tr>
      ${reservation.roomName ? `<tr><td class="k">Room</td><td class="v">${escapeHtml(reservation.roomName)}</td></tr>` : ""}
      <tr><td class="k">Status</td><td class="v">${escapeHtml(paymentStatus)}</td></tr>
    </table>
    <hr class="dash" />
    <table class="items">
      <thead><tr><th class="item">Item</th><th class="n qty">Qty</th><th class="n rate">Rate</th><th class="n amt">Amount</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <hr class="dash" />
    <table class="totals">
      <tr><td class="l">Room Price</td><td class="r">${formatReceiptMoney(reservation.roomPrice)}</td></tr>
      <tr><td class="l">Food total</td><td class="r">${formatReceiptMoney(foodTotal)}</td></tr>
      <tr class="grand"><td class="l">GRAND TOTAL</td><td class="r">${formatReceiptMoney(reservation.totalAmount)}</td></tr>
      <tr><td class="l">Paid</td><td class="r">${formatReceiptMoney(reservation.advancePayment)}</td></tr>
      <tr><td class="l">Payment method</td><td class="r">${escapeHtml(paymentMethods || (reservation.advancePayment > 0 ? "Recorded" : "—"))}</td></tr>
      ${historyRows}
      <tr class="grand"><td class="l">REMAINING</td><td class="r">${formatReceiptMoney(reservation.remainingPayment)}</td></tr>
    </table>
    ${reservation.notes ? `<hr class="dash" /><p class="note"><strong>Notes:</strong> ${escapeHtml(reservation.notes)}</p>` : ""}
    <p class="thanks">We Cook With Passion — Thank you</p>
    <div class="lx"><p class="lx-text">POWERED BY <strong>LEXCORE SOLUTIONS</strong></p></div>
    <div class="feed"></div>
  </div>
</body>
</html>`;
}

export async function printReservationFinalBill(
  reservation: ReservationFinalBill,
  restaurant?: ReceiptRestaurant
): Promise<void> {
  if (typeof window === "undefined") return;
  const paperMm: ReceiptPaperWidth = 80;
  const logo = await loadLogoDataUri();
  await printHtmlDocument(
    buildReservationFinalBillHtml(reservation, restaurant, logo, paperMm)
  );
}
