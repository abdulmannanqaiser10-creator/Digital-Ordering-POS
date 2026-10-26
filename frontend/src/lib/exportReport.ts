import * as XLSX from "xlsx";

export type ExportColumn = { key: string; label: string };
export type ExportRow = Record<string, string | number | null | undefined>;

export function exportExcel(opts: {
  filename: string;
  sheetName: string;
  columns: ExportColumn[];
  rows: ExportRow[];
  meta?: { label: string; value: string }[];
}) {
  const wb = XLSX.utils.book_new();
  const header = opts.columns.map((c) => c.label);
  const body = opts.rows.map((row) => opts.columns.map((c) => row[c.key] ?? ""));
  const metaRows = (opts.meta ?? []).map((m) => [m.label, m.value]);
  const aoa = [...metaRows, ...(metaRows.length ? [[]] : []), header, ...body];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, sheet, opts.sheetName.slice(0, 31));
  XLSX.writeFile(wb, opts.filename.endsWith(".xlsx") ? opts.filename : `${opts.filename}.xlsx`);
}

export function exportPdf(opts: {
  title: string;
  subtitle?: string;
  meta?: { label: string; value: string }[];
  columns: ExportColumn[];
  rows: ExportRow[];
  notes?: string[];
}) {
  const rowsHtml = opts.rows
    .map(
      (row) =>
        `<tr>${opts.columns
          .map((c) => `<td>${escapeHtml(String(row[c.key] ?? ""))}</td>`)
          .join("")}</tr>`
    )
    .join("");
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
    <tbody>${rowsHtml || `<tr><td colspan="${opts.columns.length}">No rows</td></tr>`}</tbody>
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

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
