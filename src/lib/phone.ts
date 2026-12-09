/** Turns 0712 345 678, +254712345678 or 712345678 into 254712345678. Returns null if invalid. */
export function normaliseKenyanPhone(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  let n = digits;
  if (n.startsWith("254")) n = n.slice(3);
  else if (n.startsWith("0")) n = n.slice(1);
  if (!/^[17]\d{8}$/.test(n)) return null;
  return "254" + n;
}
