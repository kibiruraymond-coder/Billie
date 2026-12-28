// When Billie is updated on the server, a till page opened before the update
// still runs the old code, and the server no longer recognises its requests.
// These helpers spot that and reload the page, keeping the cart.
import { unstable_isUnrecognizedActionError } from "next/navigation";
import type { CartLine } from "./cart";

const KEY = "billie_cart_after_update";

/** True when a request failed only because the page is older than the server. */
export function appWasUpdated(e: unknown) {
  if (unstable_isUnrecognizedActionError(e)) return true;
  const msg = e instanceof Error ? e.message : "";
  return /Server Action .* was not found|failed-to-find-server-action/i.test(msg);
}

/** Reload to get the new version; the cart comes back after the reload. */
export function reloadKeepingCart(cart: CartLine[]) {
  markUpdated();
  try {
    if (cart.length) sessionStorage.setItem(KEY, JSON.stringify(cart));
  } catch {
    // storage full or blocked: reload anyway
  }
  window.location.reload();
}

/** The cart saved by reloadKeepingCart, once (null when there is none). */
export function takeCartAfterUpdate(): CartLine[] | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const cart = JSON.parse(raw);
    return Array.isArray(cart) && cart.length ? cart : null;
  } catch {
    return null;
  }
}

/** The server's current version, or null when it can't be reached. */
export async function serverVersion(): Promise<string | null> {
  try {
    const r = await fetch("/api/version", { cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    return typeof j.version === "string" ? j.version : null;
  } catch {
    return null;
  }
}

const UPDATED = "billie_just_updated";

/** Call just before reloading for an update, so the new page can say "up to date". */
export function markUpdated() {
  try {
    sessionStorage.setItem(UPDATED, "1");
  } catch {
    // storage blocked: no message, still reloads
  }
}

/** True once after a reload for an update. */
export function takeUpdatedFlag() {
  try {
    const v = sessionStorage.getItem(UPDATED);
    sessionStorage.removeItem(UPDATED);
    return v === "1";
  } catch {
    return false;
  }
}
