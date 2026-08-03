/**
 * Shared CSV export used by every "Export CSV" button across the app (Accounting
 * Dashboard's three tabs, Owner Dashboard's Overview) - one place to fix quoting/escaping
 * bugs rather than each screen rolling its own.
 */

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? "" : String(value);
  // Quote whenever the cell contains a comma, quote, or newline - and double up any
  // internal quotes - otherwise a value like `Smith, John` would split into two columns.
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportToCsv(
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][],
) {
  // An empty headers array means the caller is building a free-form sheet (e.g. a
  // labeled summary block) rather than a single-header table - skip the blank line
  // a literal empty row would otherwise add.
  const allRows = headers.length > 0 ? [headers, ...rows] : rows;
  const lines = allRows.map((row) => row.map(escapeCsvCell).join(","));
  // Leading BOM so Excel (not just browsers) opens it as UTF-8 instead of guessing wrong.
  const csvContent = "﻿" + lines.join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
