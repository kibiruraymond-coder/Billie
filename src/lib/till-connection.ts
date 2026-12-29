// Is the shop's till really the one Safaricom sends payments for? Works out what to tell the owner and cashier.

export type TillConnectionShop = {
  mpesaEnabled: boolean;
  mpesaEnv: "sandbox" | "production";
  mpesaType: "paybill" | "till";
  mpesaShortcode: string | null;
  mpesaTillNumber: string | null;
  c2bRegisteredAt: Date | null;
  c2bRegisteredUrl: string | null;
  c2bRegisteredFor: string | null;
};

/** The mode, store number and till number a connection was made for. */
export function connectionKey(shop: Pick<TillConnectionShop, "mpesaEnv" | "mpesaType" | "mpesaShortcode" | "mpesaTillNumber">) {
  return [shop.mpesaEnv, shop.mpesaShortcode ?? "", shop.mpesaType === "till" ? shop.mpesaTillNumber ?? "" : ""].join(":");
}

/** Same mode and store number: what Safaricom actually ties the address to. */
export function sameShortcode(a: string | null, b: string) {
  return a !== null && a.split(":").slice(0, 2).join(":") === b.split(":").slice(0, 2).join(":");
}

export type TillConnection =
  | "none" // never connected
  | "moved" // Billie's web address changed since
  | "changed" // the till, store number or mode changed since
  | "testing" // connected in sandbox: real payments never arrive
  | "unverified" // connected before Billie kept track of which till it was for
  | "ok";

export function tillConnection(shop: TillConnectionShop, confirmationUrl: string): TillConnection {
  if (!shop.c2bRegisteredAt) return "none";
  if (shop.c2bRegisteredUrl !== confirmationUrl.slice(0, 255)) return "moved";
  if (shop.c2bRegisteredFor !== null && shop.c2bRegisteredFor !== connectionKey(shop)) return "changed";
  if (shop.mpesaEnv === "sandbox") return "testing";
  return shop.c2bRegisteredFor === null ? "unverified" : "ok";
}

const DAY_MS = 24 * 3600_000;

/** What to warn the cashier about on the Paid to till screen, or null when all looks well. */
export function tillProblem(state: TillConnection, lastPaymentAt: Date | null, now = Date.now()): string | null {
  switch (state) {
    case "none":
      return null; // the till shows its own "not connected" notice
    case "moved":
      return "Billie's web address changed, so payments to the till no longer reach this screen.";
    case "changed":
      return "The till number or M-Pesa settings changed after till payments were connected, so payments to this till do not reach Billie yet.";
    case "testing":
      return "M-Pesa is in testing mode, so real payments do not reach Billie.";
    case "unverified":
      return !lastPaymentAt || now - lastPaymentAt.getTime() > DAY_MS
        ? "No payment to the till has reached Billie in the last 24 hours. The till may need connecting again."
        : null;
    case "ok":
      return lastPaymentAt ? null : "No payment to this till has reached Billie yet.";
  }
}
