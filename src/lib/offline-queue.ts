// Sales made while the till has no internet are kept on the device and sent later.
export type OfflineSale = {
  clientId: string;
  createdAt: string;
  lines: { productId: number; quantity: number; unitPriceCents: number; name: string }[];
  totalCents: number;
  payment: { method: "cash"; tenderedCents: number } | { method: "mpesa"; code: string; cashCents?: number };
};

const KEY = "billie_offline_sales";

export function readQueue(): OfflineSale[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

export function addToQueue(s: OfflineSale) {
  localStorage.setItem(KEY, JSON.stringify([...readQueue(), s]));
}

export function removeFromQueue(ids: string[]) {
  const done = new Set(ids);
  localStorage.setItem(KEY, JSON.stringify(readQueue().filter((s) => !done.has(s.clientId))));
}

export function newClientId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** True when an error means the server could not be reached (not a refused sale). */
export function isNetworkError(e: unknown) {
  return e instanceof TypeError || (typeof navigator !== "undefined" && !navigator.onLine);
}

/** Sales the server refused are moved aside (kept, not retried) so they can be checked by hand. */
export function parkFailed(ids: string[]) {
  const bad = new Set(ids);
  const q = readQueue();
  const failed = JSON.parse(localStorage.getItem(KEY + "_failed") || "[]");
  localStorage.setItem(KEY + "_failed", JSON.stringify([...failed, ...q.filter((s) => bad.has(s.clientId))]));
  localStorage.setItem(KEY, JSON.stringify(q.filter((s) => !bad.has(s.clientId))));
}
