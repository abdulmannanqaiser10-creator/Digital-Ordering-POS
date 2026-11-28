import * as XLSX from "xlsx-js-style";

export type ExportColumn = { key: string; label: string };
export type ExportRow = Record<string, string | number | null | undefined | Date>;

/** Excel number formats applied to a column (body cells *and* the totals row). */
export type CellFormat = "money" | "int" | "percent" | "date" | "text";

const NUMBER_FORMATS: Record<Exclude<CellFormat, "text">, string> = {
  money: '"Rs. "#,##0.00;[Red]-"Rs. "#,##0.00',
  int: "#,##0",
  percent: '0.0"%"',
  date: "dd-mmm-yyyy",
};

export type ExportSheet = {
  /** Sheet tab name — sanitised to Excel's 31-character, no-special-chars rule. */
  name: string;
  columns: ExportColumn[];
  rows: ExportRow[];
  /** Cell format per column key. Unformatted columns stay plain text/number. */
  formats?: Record<string, CellFormat>;
  /** Totals row written under the body and excluded from the filter range. */
  totals?: { label: string; values: Record<string, number> };
  /**
   * Per-row cell formats (row index → column key → format). Used by sheets
   * where one column mixes money, counts and percents (e.g. Summary).
   * Overrides `formats` for the cells it names.
   */
  formatsByRow?: Record<number, Record<string, CellFormat>>;
  /** Banner written above the table (report name + period/filters). */
  header?: { title: string; subtitle: string };
};

export type ExportWorkbookOptions = {
  filename: string;
  sheets: ExportSheet[];
};

/** Brand palette reused for fills, borders and the header band. */
const C = {
  gold: "C6A15B",
  goldDeep: "8A6A20",
  ink: "2B2724",
  muted: "6B655D",
  line: "E0D8C8",
  zebra: "FBF8F2",
  total: "F2E9D6",
};

const cellBorder = (color = C.line): Record<string, { style: string; color: { rgb: string } }> => ({
  top: { style: "thin", color: { rgb: color } },
  bottom: { style: "thin", color: { rgb: color } },
  left: { style: "thin", color: { rgb: color } },
  right: { style: "thin", color: { rgb: color } },
});

const baseFont = { name: "Calibri", sz: 10, color: { rgb: C.ink } } as const;

/** Numeric columns keep real numbers (so Excel can sum them); text stays text. */
function coerce(value: ExportRow[string], format: CellFormat | undefined): string | number | Date | null {
  if (value === null || value === undefined) return format && format !== "text" && format !== "date" ? 0 : "";
  if (format === "date") {
    if (value instanceof Date) return value;
    const parsed = new Date(String(value));
    return Number.isNaN(parsed.getTime()) ? String(value) : parsed;
  }
  if (format === "money" || format === "int" || format === "percent") {
    const num = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.-]/g, ""));
    return Number.isFinite(num) ? num : 0;
  }
  return value as string | number;
}

function safeSheetName(raw: string, taken: Set<string>): string {
  const cleaned = raw.replace(/[:\\/?*[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || "Sheet";
  let name = cleaned;
  let suffix = 2;
  while (taken.has(name.toLowerCase())) {
    const room = 31 - String(suffix).length - 1;
    name = `${cleaned.slice(0, room)} ${suffix}`;
    suffix += 1;
  }
  taken.add(name.toLowerCase());
  return name;
}

function columnWidth(label: string, values: string[]): number {
  const longest = values.reduce((max, v) => Math.max(max, v.length), 0);
  return Math.min(46, Math.max(label.length + 3, longest + 2, 9));
}

/** Build the workbook without writing it, so it can be asserted in tests too. */
export function buildWorkbook(opts: ExportWorkbookOptions): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const taken = new Set<string>();

  for (const sheet of opts.sheets) {
    const { columns, rows, formats, totals } = sheet;
    const headerRow = columns.map((c) => c.label);
    const body = rows.map((row) => columns.map((c) => coerce(row[c.key], formats?.[c.key])));

    const prefix: (string | number | Date | null)[][] = sheet.header
      ? [[sheet.header.title], [sheet.header.subtitle], []]
      : [];
    const offset = prefix.length;
    const aoa: (string | number | Date | null)[][] = [...prefix, headerRow, ...body];
    let totalsRow = -1;
    if (totals) {
      totalsRow = aoa.length;
      aoa.push(
        columns.map((c, index) => {
          if (index === 0) return totals.label;
          const v = totals.values[c.key];
          if (v === undefined) return "";
          const format = formats?.[c.key];
          return coerce(v, format === "date" || format === "text" ? "money" : format);
        })
      );
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const lastCol = Math.max(0, columns.length - 1);
    const merges: XLSX.Range[] = [];
    if (offset > 0 && lastCol > 0) {
      merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } });
      merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } });
    }
    if (merges.length) ws["!merges"] = merges;

    // ---- banner ----
    if (offset > 0) {
      const title = ws[XLSX.utils.encode_cell({ r: 0, c: 0 })];
      if (title) {
        title.s = {
          font: { ...baseFont, sz: 14, bold: true, color: { rgb: "FFFFFF" } },
          fill: { patternType: "solid", fgColor: { rgb: C.goldDeep } },
          alignment: { horizontal: "left", vertical: "center", indent: 1 },
        };
      }
      const subtitle = ws[XLSX.utils.encode_cell({ r: 1, c: 0 })];
      if (subtitle) {
        subtitle.s = {
          font: { ...baseFont, sz: 10, italic: true, color: { rgb: C.muted } },
          fill: { patternType: "solid", fgColor: { rgb: C.zebra } },
          alignment: { horizontal: "left", vertical: "center", indent: 1 },
        };
      }
      for (let c = 1; c <= lastCol; c += 1) {
        for (const r of [0, 1]) {
          const addr = XLSX.utils.encode_cell({ r, c });
          if (!ws[addr]) ws[addr] = { t: "s", v: "" };
          ws[addr].s = {
            fill: { patternType: "solid", fgColor: { rgb: r === 0 ? C.goldDeep : C.zebra } },
          };
        }
      }
    }

    // ---- header band ----
    for (let c = 0; c <= lastCol; c += 1) {
      const addr = XLSX.utils.encode_cell({ r: offset, c });
      const cell = ws[addr];
      if (!cell) continue;
      cell.s = {
        font: { ...baseFont, sz: 10, bold: true, color: { rgb: "FFFFFF" } },
        fill: { patternType: "solid", fgColor: { rgb: C.gold } },
        alignment: { horizontal: "center", vertical: "center", wrapText: false },
        border: cellBorder(C.goldDeep),
      };
    }

    // ---- number formats ----
    const formatFor = (ci: number): CellFormat | undefined => formats?.[columns[ci].key];
    for (let ci = 0; ci <= lastCol; ci += 1) {
      const format = formatFor(ci);
      if (!format || format === "text") continue;
      const z = NUMBER_FORMATS[format];
      for (let ri = offset + 1; ri < aoa.length; ri += 1) {
        const addr = XLSX.utils.encode_cell({ r: ri, c: ci });
        const cell = ws[addr];
        if (cell && cell.t !== "s") cell.z = z;
      }
    }

    // Per-row overrides for mixed columns (Summary's Value column mixes
    // counts, money and percents — one z per cell, not per column).
    if (sheet.formatsByRow) {
      for (const [rowIndexRaw, rowFormats] of Object.entries(sheet.formatsByRow)) {
        const bodyRow = Number(rowIndexRaw);
        if (!Number.isInteger(bodyRow) || bodyRow < 0 || bodyRow >= rows.length) continue;
        columns.forEach((c, ci) => {
          const format = rowFormats[c.key];
          if (!format || format === "text") return;
          const addr = XLSX.utils.encode_cell({ r: offset + 1 + bodyRow, c: ci });
          const cell = ws[addr];
          if (cell && cell.t !== "s") cell.z = NUMBER_FORMATS[format];
        });
      }
    }

    // ---- body + totals styling ----
    for (let ri = offset + 1; ri < aoa.length; ri += 1) {
      const isTotals = ri === totalsRow;
      const striped = !isTotals && (ri - offset) % 2 === 0;
      for (let ci = 0; ci <= lastCol; ci += 1) {
        const addr = XLSX.utils.encode_cell({ r: ri, c: ci });
        const cell = ws[addr];
        if (!cell) continue;
        const numeric = cell.t === "n" || cell.t === "d";
        const alignment = {
          horizontal: ci === 0 ? "left" : numeric ? "right" : "left",
          vertical: "center",
        } as const;
        cell.s = isTotals
          ? {
              font: { ...baseFont, bold: true, color: { rgb: C.ink } },
              fill: { patternType: "solid", fgColor: { rgb: C.total } },
              alignment,
              border: {
                top: { style: "medium", color: { rgb: C.gold } },
                bottom: { style: "thin", color: { rgb: C.gold } },
                left: { style: "thin", color: { rgb: C.line } },
                right: { style: "thin", color: { rgb: C.line } },
              },
            }
          : {
              font: { ...baseFont, bold: ci === 0 },
              ...(striped ? { fill: { patternType: "solid", fgColor: { rgb: C.zebra } } } : {}),
              alignment,
              border: cellBorder(),
            };
      }
    }

    // Readable column widths, measured from headers and values.
    ws["!cols"] = columns.map((c) => ({
      wch: columnWidth(
        c.label,
        rows.map((row) => {
          const v = row[c.key];
          if (v instanceof Date) return v.toISOString().slice(0, 10);
          return v === null || v === undefined ? "" : String(v);
        })
      ),
    }));
    ws["!rows"] = aoa.map((_, ri) => ({
      hpt: ri === 0 && offset > 0 ? 26 : ri === 1 && offset > 0 ? 18 : ri === offset ? 22 : 17,
    }));

    // Filter covers header + body only, so the TOTAL row never joins a sort.
    if (rows.length > 0) {
      ws["!autofilter"] = {
        ref: XLSX.utils.encode_range({
          s: { r: offset, c: 0 },
          e: { r: offset + rows.length, c: lastCol },
        }),
      };
    }
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName(sheet.name, taken));
  }

  return wb;
}

/** Build the workbook and hand it to the browser (or disk, under Node). */
export function exportWorkbook(opts: ExportWorkbookOptions): void {
  const wb = buildWorkbook(opts);
  const filename = opts.filename.endsWith(".xlsx") ? opts.filename : `${opts.filename}.xlsx`;
  XLSX.writeFile(wb, filename, { bookType: "xlsx", cellDates: true });
}

export function exportPdf(opts: {
  title: string;
  subtitle?: string;
  meta?: { label: string; value: string }[];
  columns: ExportColumn[];
  rows: ExportRow[];
  totals?: { label: string; values: Record<string, number> };
  notes?: string[];
}) {
  const cell = (value: ExportRow[string]) => escapeHtml(value === null || value === undefined ? "" : String(value));
  const rowsHtml = opts.rows
    .map((row) => `<tr>${opts.columns.map((c) => `<td>${cell(row[c.key])}</td>`).join("")}</tr>`)
    .join("");
  const totalsHtml = opts.totals
    ? `<tr class="total"><td>${escapeHtml(opts.totals.label)}</td>${opts.columns
        .slice(1)
        .map((c) => `<td>${escapeHtml(formatInline(opts.totals!.values[c.key]))}</td>`)
        .join("")}</tr>`
    : "";
  const metaHtml = (opts.meta ?? [])
    .map((m) => `<div class="meta"><span>${escapeHtml(m.label)}</span><strong>${escapeHtml(m.value)}</strong></div>`)
    .join("");
  const notesHtml = (opts.notes ?? []).map((n) => `<p class="note">${escapeHtml(n)}</p>`).join("");
  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(opts.title)}</title>
  <style>
    body { font-family: Inter, Arial, sans-serif; color: #1d2227; padding: 24px; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .sub { color: #5e5a52; margin-bottom: 16px; font-size: 12px; }
    .meta { display: flex; justify-content: space-between; font-size: 12px; padding: 4px 0; border-bottom: 1px solid #eee; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 11px; }
    th { text-align: left; background: #f4f0e9; padding: 8px; border-bottom: 1px solid #e0d8c8; }
    td { padding: 7px 8px; border-bottom: 1px solid #f0ebe3; }
    tr.total td { font-weight: 700; background: #faf6ee; border-top: 2px solid #c6a15b; }
    .note { font-size: 11px; color: #5e5a52; margin-top: 12px; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(opts.title)}</h1>
  ${opts.subtitle ? `<p class="sub">${escapeHtml(opts.subtitle)}</p>` : ""}
  ${metaHtml}
  <table>
    <thead><tr>${opts.columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join("")}</tr></thead>
    <tbody>${rowsHtml || `<tr><td colspan="${opts.columns.length}">No rows</td></tr>`}${totalsHtml}</tbody>
  </table>
  ${notesHtml}
</body>
</html>`;

  const popup = window.open("", "_blank", "noopener,noreferrer,width=900,height=700");
  if (!popup) return;
  popup.document.open();
  popup.document.write(html);
  popup.document.close();
  popup.focus();
  popup.print();
}

function formatInline(value: number | undefined) {
  if (value === undefined) return "";
  return new Intl.NumberFormat("en-PK", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value);
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
