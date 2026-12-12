import { sanitizeFileName } from "@/lib/config";

const FORMULA_PREFIX_RE = /^[\s\u0000-\u001F\u007F]*[=+\-@\t\r|]/;

export function neutralizeCsvCell(val: string | number): string {
  const raw = String(val ?? "");
  const safe = FORMULA_PREFIX_RE.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const csv = [
    headers.map(neutralizeCsvCell).join(","),
    ...rows.map((r) => r.map(neutralizeCsvCell).join(",")),
  ].join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = sanitizeFileName(filename, "export.csv");
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
