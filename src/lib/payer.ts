// Who paid: the name Safaricom gave, or else their phone number (partly hidden).

/** 254712345678 or 0712345678 → "0712 *** 678". Masked numbers from Safaricom are kept as sent. Hashes give null. */
export function shortPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const p = phone.trim();
  if (p.includes("*")) return p.replace(/^254/, "0");
  const digits = p.replace(/\D/g, "");
  if (digits.length !== p.replace(/[\s+-]/g, "").length) return null; // a hash, not a number
  let n = digits;
  if (n.startsWith("254") && n.length === 12) n = "0" + n.slice(3);
  if (n.length !== 10) return null;
  return `${n.slice(0, 4)} *** ${n.slice(7)}`;
}

export function payerLabel(name: string | null | undefined, phone: string | null | undefined): string | null {
  return name?.trim() || shortPhone(phone);
}
