// Turns text read from a photo of a supplier receipt or a handwritten stock list
// into purchase order lines. Runs in the browser, so no server or paid service is needed.

export type ParsedLine = {
  text: string;
  name: string;
  quantity: number | null;
  /** Buying price per unit, in shillings. */
  price: number | null;
};

export type MatchProduct = { id: number; name: string; barcode: string | null };

// Lines that are about the receipt, not a product.
const SKIP = /\b(sub\s*-?\s*total|total|vat|tax|change|cash|tendered|balance|paid|amount|m-?pesa|till|paybill|pin|receipt|invoice|date|time|tel|phone|served|thank|welcome|discount|qty|description|item|price|kra|cu\s*serial|signature)\b/i;

/** "1,248.00" → 1248; "1.248,00" stays simple: commas are thousands separators. */
function toNumber(s: string) {
  return Number(s.replace(/,/g, ""));
}

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, b * 0.02);

/** Works out quantity and unit price from the numbers on a line (in the order they appear). */
export function quantityAndPrice(nums: number[]): { quantity: number | null; price: number | null } {
  if (nums.length === 0) return { quantity: null, price: null };
  if (nums.length >= 3) {
    // Usually: quantity, unit price, line total (maybe with an item code first).
    for (let i = 0; i + 2 < nums.length; i++) {
      const [q, p, t] = [nums[i], nums[i + 1], nums[i + 2]];
      if (near(q * p, t)) return { quantity: q, price: p };
      if (near(p * q, t)) return { quantity: q, price: p };
    }
    const [a, b, c] = nums.slice(-3);
    if (near(b * a, c)) return { quantity: a, price: b };
    // price, quantity, total
    if (near(a * b, c) || near(b * a, c)) return { quantity: b, price: a };
    return { quantity: a, price: b };
  }
  if (nums.length === 2) {
    const [a, b] = nums;
    // "24 52" or "24 x 52": small whole number first is the quantity.
    if (Number.isInteger(a) && a > 0 && a <= 1000 && a < b) return { quantity: a, price: b };
    // "52 1248": unit price and line total.
    if (a > 0 && Number.isInteger(Math.round((b / a) * 1000) / 1000) && b / a >= 1 && b / a <= 1000) return { quantity: Math.round(b / a), price: a };
    return { quantity: a, price: b };
  }
  // One number: on a handwritten list it is usually how many.
  const n = nums[0];
  return Number.isInteger(n) && n <= 1000 ? { quantity: n, price: null } : { quantity: 1, price: n };
}

export function parseReceiptText(text: string): ParsedLine[] {
  const out: ParsedLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (line.length < 3) continue;
    if (SKIP.test(line)) continue;
    // Pull out numbers like 24, 52.00, 1,248.00. "x" / "@" between numbers is just a separator.
    const numMatches = [...line.matchAll(/(?<![\w.,])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?![\w,]|\.\d)/g)];
    const nums = numMatches.map((m) => toNumber(m[0])).filter((n) => Number.isFinite(n));
    // Keep sizes like "500ml" or "2kg" in the name: they were not taken as numbers above.
    let name = line;
    for (const m of numMatches) name = name.replace(m[0], " ");
    name = name.replace(/(^|\s)[x@](?=\s|$)/gi, " ").replace(/[*=:|]/g, " ").replace(/\b(ksh|kes|sh|shs|pcs|pc|each|ea)\b\.?/gi, " ").replace(/\s+/g, " ").trim();
    if (!/[a-z]{2}/i.test(name)) continue;
    const { quantity, price } = quantityAndPrice(nums);
    out.push({ text: line, name, quantity, price });
  }
  return out;
}

// ---- matching a read name to a product ----

function normalise(s: string) {
  return s
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function bigrams(s: string) {
  const t = ` ${s} `;
  const m = new Map<string, number>();
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** 0 to 1: how alike two names are (letter pairs in common), forgiving OCR slips. */
export function similarity(a: string, b: string) {
  const x = bigrams(normalise(a));
  const y = bigrams(normalise(b));
  let both = 0;
  let total = 0;
  for (const [g, n] of x) {
    both += Math.min(n, y.get(g) ?? 0);
    total += n;
  }
  for (const n of y.values()) total += n;
  return total ? (2 * both) / total : 0;
}

/** The product a read line most likely means, or null when nothing is close enough. */
export function matchProduct(name: string, products: MatchProduct[], threshold = 0.45, rawText = name): { product: MatchProduct; score: number } | null {
  const n = normalise(name);
  if (!n) return null;
  const digits = rawText.replace(/\D/g, "");
  let best: { product: MatchProduct; score: number } | null = null;
  for (const p of products) {
    if (p.barcode && p.barcode.length >= 6 && digits.includes(p.barcode)) return { product: p, score: 1 };
    let score = similarity(n, p.name);
    // Every word of the product name appears on the line: a strong sign.
    const words = normalise(p.name).split(" ").filter((w) => w.length > 2);
    if (words.length && words.every((w) => n.includes(w))) score = Math.max(score, 0.8);
    if (!best || score > best.score) best = { product: p, score };
  }
  return best && best.score >= threshold ? best : null;
}
