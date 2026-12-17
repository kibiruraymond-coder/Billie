// All money in Billie is handled as whole cents (integers).

export function toCents(input: string | number): number {
  const n = typeof input === "number" ? input : Number(String(input).replace(/[, ]/g, ""));
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}

export function formatKes(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString("en-KE");
  const frac = abs % 100;
  return `${sign}KES ${whole}${frac ? "." + String(frac).padStart(2, "0") : ""}`;
}

/** Rounds a quantity to 3 decimal places (grams / millilitres). */
export function roundQty(q: number): number {
  return Math.round(q * 1000) / 1000;
}

/** Line total for qty × unit price, rounded to the nearest cent. */
export function lineTotal(qty: number, unitPriceCents: number): number {
  return Math.round(roundQty(qty) * unitPriceCents);
}

export type Unit = "piece" | "kg" | "litre" | "pack";

/** Loose goods (rice, sugar, cooking oil) that are weighed or measured at the till. */
export function isMeasured(unit: Unit | string): boolean {
  return unit === "kg" || unit === "litre";
}

export function unitShort(unit: Unit | string): string {
  return unit === "kg" ? "kg" : unit === "litre" ? "L" : "";
}

/** "0.5 kg", "1.25 L", or just "3" for items sold by the piece. */
export function formatQty(qty: number, unit: Unit | string): string {
  const u = unitShort(unit);
  return u ? `${roundQty(qty)} ${u}` : String(roundQty(qty));
}

/**
 * The quantity (to 3 decimals) whose line total is closest to the money the
 * customer wants to spend, e.g. "KES 50 worth" of rice at KES 120/kg = 0.417 kg.
 */
export function qtyForAmount(amountCents: number, unitPriceCents: number): number {
  if (!(amountCents > 0) || !(unitPriceCents > 0)) return 0;
  const exact = amountCents / unitPriceCents;
  const lo = Math.max(0.001, Math.floor(exact * 1000) / 1000);
  const hi = Math.ceil(exact * 1000) / 1000;
  return Math.abs(lineTotal(lo, unitPriceCents) - amountCents) <= Math.abs(lineTotal(hi, unitPriceCents) - amountCents)
    ? lo
    : hi;
}
