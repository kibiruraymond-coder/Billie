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
