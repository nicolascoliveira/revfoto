/**
 * Neutraliza valores potencialmente interpretados como fórmulas pelo Excel/Calc
 * (prefixos =, +, -, @, tab ou CR) antes de serializar células CSV RFC 4180.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const stripped = raw.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
  const formulaSafe = /^[=+\-@\t\r]/.test(stripped) ? `'${stripped}` : stripped;
  const escaped = formulaSafe.replaceAll('"', '""');
  return `"${escaped}"`;
}

export function buildCsvDocument(
  headers: string[],
  rows: Array<Array<unknown>>
): string {
  const lines = [
    headers.map(escapeCsvCell).join(";"),
    ...rows.map((row) => row.map(escapeCsvCell).join(";")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

