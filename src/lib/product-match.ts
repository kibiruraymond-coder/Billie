// Telling when two products are the same product (no database here, so tests can use it).
type ProductKeyFields = { name: string; barcode: string | null; priceCents: number; unit: string };

/** Same product twice: same name (ignoring case and spaces), price, unit and barcode. */
export function duplicateKey(p: ProductKeyFields) {
  return [p.name.trim().replace(/\s+/g, " ").toLowerCase(), p.priceCents, p.unit, p.barcode ?? ""].join("|");
}

export type ExistingProduct = { id: number; name: string; barcode: string | null; priceCents: number };

/**
 * Finds the product an imported line is about, so importing a file again updates
 * products instead of adding copies. Barcode first; then the same name (ignoring
 * case and spaces), preferring one at the same price. `used` holds products already
 * matched in this file, so a file listing "1PC" twice at two prices keeps both.
 */
export function matchImportRow(
  existing: ExistingProduct[],
  row: { name: string; barcode?: string; priceCents: number },
  used: Set<number>,
): ExistingProduct | undefined {
  if (row.barcode) {
    const byCode = existing.find((p) => p.barcode === row.barcode);
    if (byCode) return used.has(byCode.id) ? undefined : byCode;
  }
  const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
  const name = norm(row.name);
  const same = existing.filter((p) => !used.has(p.id) && norm(p.name) === name && (!row.barcode || !p.barcode));
  return same.find((p) => p.priceCents === row.priceCents) ?? same[0];
}
