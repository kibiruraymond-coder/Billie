// Turns the rows of an uploaded spreadsheet (Excel or CSV) into the text the
// "Paste from a spreadsheet" import understands: one product per line,
// tab separated, in the order name, barcode, price, cost, stock, category.

export type Cell = string | number | boolean | Date | null | undefined;

const FIELDS = ["name", "barcode", "price", "cost", "stock", "category"] as const;
type Field = (typeof FIELDS)[number];

// Header words people commonly use for each column. Checked in this order, so
// "cost price" lands on cost before the looser "price" match can claim it.
const HEADER_WORDS: [Field, RegExp][] = [
  ["barcode", /^(barcode|bar code|ean|upc|gtin|code|item code|product code|sku|plu)$/],
  ["cost", /(cost|buying|purchase|\bbp\b)/],
  ["price", /(price|selling|retail|\bsp\b|\brrp\b|amount)/],
  ["stock", /(stock|\bqty\b|quantity|on hand|\bunits\b|^count$)/],
  ["category", /(category|department|\bdept\b|\bgroup\b|\bsection\b|^type$)/],
  ["name", /(name|product|item|description|\bdesc\b)/],
];

function norm(c: Cell): string {
  return String(c ?? "").trim().toLowerCase().replace(/[_\-.:#()]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Works out which column holds which field from a header row, or null if it isn't one. */
export function mapHeader(row: Cell[]): Partial<Record<Field, number>> | null {
  const map: Partial<Record<Field, number>> = {};
  row.forEach((cell, i) => {
    const h = norm(cell);
    if (!h) return;
    for (const [field, re] of HEADER_WORDS) {
      if (map[field] === undefined && re.test(h)) {
        map[field] = i;
        return;
      }
    }
  });
  return map.name !== undefined && map.price !== undefined ? map : null;
}

function cellText(c: Cell): string {
  if (c === null || c === undefined) return "";
  if (c instanceof Date) return c.toISOString().slice(0, 10);
  // Barcodes stored as numbers must not turn into 6.16E+12.
  if (typeof c === "number") return Number.isInteger(c) ? c.toFixed(0) : String(c);
  return String(c).replace(/[\t\r\n]+/g, " ").trim();
}

/**
 * Converts spreadsheet rows to import text. If the first non-empty row is a
 * header, columns are matched by name; otherwise the standard order is assumed.
 */
export function rowsToImportText(rows: Cell[][]): { text: string; count: number } {
  const filled = rows.filter((r) => r.some((c) => cellText(c) !== ""));
  if (!filled.length) return { text: "", count: 0 };
  let map = mapHeader(filled[0]);
  let body = filled;
  if (map) body = filled.slice(1);
  else map = Object.fromEntries(FIELDS.map((f, i) => [f, i]));
  const lines = body.map((r) => FIELDS.map((f) => (map[f] === undefined ? "" : cellText(r[map[f]!]))).join("\t"));
  return { text: lines.join("\n"), count: lines.length };
}

/** Picks the sheet that looks like a product list (has name + price headers), else the first. */
export function pickSheet(sheets: { name: string; rows: Cell[][] }[]) {
  return (
    sheets.find((s) => {
      const first = s.rows.find((r) => r.some((c) => cellText(c) !== ""));
      return first && mapHeader(first);
    }) ?? sheets[0]
  );
}
