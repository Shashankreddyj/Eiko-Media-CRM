import ExcelJS from 'exceljs';
// Guard against CSV/Excel formula injection: values beginning with = + - @ are prefixed with a quote.
const safe = (v) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const csvCell = (v) => { v = safe(v); if (v == null) return ''; const s = String(v); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export function toCsv(columns, rows) {
  return '\uFEFF' + [columns.map((c) => csvCell(c.header)).join(','), ...rows.map((r) => columns.map((c) => csvCell(r[c.key])).join(','))].join('\r\n');
}
export async function toXlsx(columns, rows, sheet = 'Export') {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet(sheet.slice(0, 31));
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: Math.min(40, Math.max(12, c.header.length + 4)) }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(Object.fromEntries(columns.map((c) => [c.key, safe(r[c.key])])));
  const out = await wb.xlsx.writeBuffer();
  return typeof Buffer !== 'undefined' ? Buffer.from(out) : new Uint8Array(out);
}
