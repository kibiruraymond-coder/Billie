import "server-only";

// Safaricom Daraja: M-Pesa Express (STK push) and STK query.
// MPESA_BASE_URL can point at a mock server in tests.

export type MpesaConfig = {
  env: "sandbox" | "production";
  type: "paybill" | "till";
  shortcode: string; // BusinessShortCode (paybill, or the till's store number)
  tillNumber?: string | null; // PartyB for Buy Goods tills
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
};

function baseUrl(env: MpesaConfig["env"]) {
  if (process.env.MPESA_BASE_URL) return process.env.MPESA_BASE_URL;
  return env === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
}

/** Daraja wants Nairobi time as YYYYMMDDHHMMSS. */
export function darajaTimestamp(now = new Date()): string {
  const t = new Date(now.getTime() + 3 * 3600_000).toISOString();
  return t.slice(0, 19).replace(/[-T:]/g, "");
}

export function darajaPassword(shortcode: string, passkey: string, timestamp: string) {
  return Buffer.from(shortcode + passkey + timestamp).toString("base64");
}

const tokens = new Map<string, { token: string; expires: number }>();

async function accessToken(cfg: MpesaConfig): Promise<string> {
  const cacheKey = cfg.env + cfg.consumerKey;
  const hit = tokens.get(cacheKey);
  if (hit && hit.expires > Date.now()) return hit.token;
  const auth = Buffer.from(`${cfg.consumerKey}:${cfg.consumerSecret}`).toString("base64");
  const res = await fetch(`${baseUrl(cfg.env)}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${auth}` },
    cache: "no-store",
  });
  if (!res.ok) throw new MpesaError(`M-Pesa sign-in failed (${res.status}). Check the consumer key and secret.`);
  const body = (await res.json()) as { access_token: string; expires_in: string | number };
  tokens.set(cacheKey, { token: body.access_token, expires: Date.now() + (Number(body.expires_in) - 60) * 1000 });
  return body.access_token;
}

export class MpesaError extends Error {}

async function post<T>(cfg: MpesaConfig, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${baseUrl(cfg.env)}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await accessToken(cfg)}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as T & { errorMessage?: string };
  if (!res.ok) throw new MpesaError(json.errorMessage || `M-Pesa request failed (${res.status})`);
  return json;
}

export async function stkPush(
  cfg: MpesaConfig,
  opts: { phone: string; amount: number; reference: string; description: string; callbackUrl: string },
) {
  const timestamp = darajaTimestamp();
  const res = await post<{
    MerchantRequestID: string;
    CheckoutRequestID: string;
    ResponseCode: string;
    ResponseDescription: string;
    CustomerMessage: string;
  }>(cfg, "/mpesa/stkpush/v1/processrequest", {
    BusinessShortCode: cfg.shortcode,
    Password: darajaPassword(cfg.shortcode, cfg.passkey, timestamp),
    Timestamp: timestamp,
    TransactionType: cfg.type === "till" ? "CustomerBuyGoodsOnline" : "CustomerPayBillOnline",
    Amount: opts.amount,
    PartyA: opts.phone,
    PartyB: cfg.type === "till" && cfg.tillNumber ? cfg.tillNumber : cfg.shortcode,
    PhoneNumber: opts.phone,
    CallBackURL: opts.callbackUrl,
    AccountReference: opts.reference.slice(0, 12),
    TransactionDesc: opts.description.slice(0, 13),
  });
  if (res.ResponseCode !== "0") throw new MpesaError(res.ResponseDescription || "M-Pesa did not accept the request");
  return { checkoutRequestId: res.CheckoutRequestID, merchantRequestId: res.MerchantRequestID };
}

export async function stkQuery(cfg: MpesaConfig, checkoutRequestId: string) {
  const timestamp = darajaTimestamp();
  return post<{ ResponseCode?: string; ResultCode?: string | number; ResultDesc?: string }>(
    cfg,
    "/mpesa/stkpushquery/v1/query",
    {
      BusinessShortCode: cfg.shortcode,
      Password: darajaPassword(cfg.shortcode, cfg.passkey, timestamp),
      Timestamp: timestamp,
      CheckoutRequestID: checkoutRequestId,
    },
  );
}

export type StkCallback = {
  Body: {
    stkCallback: {
      MerchantRequestID: string;
      CheckoutRequestID: string;
      ResultCode: number;
      ResultDesc: string;
      CallbackMetadata?: { Item: { Name: string; Value?: string | number }[] };
    };
  };
};

export function parseCallback(body: StkCallback) {
  const cb = body?.Body?.stkCallback;
  if (!cb?.CheckoutRequestID) return null;
  const items = cb.CallbackMetadata?.Item ?? [];
  const get = (n: string) => items.find((i) => i.Name === n)?.Value;
  return {
    checkoutRequestId: cb.CheckoutRequestID,
    resultCode: Number(cb.ResultCode),
    resultDesc: cb.ResultDesc,
    amount: get("Amount") !== undefined ? Number(get("Amount")) : undefined,
    receiptNumber: get("MpesaReceiptNumber") !== undefined ? String(get("MpesaReceiptNumber")) : undefined,
    phone: get("PhoneNumber") !== undefined ? String(get("PhoneNumber")) : undefined,
  };
}

/** Plain-language message for the cashier. */
export function resultMessage(code: number | string, desc?: string): string {
  switch (String(code)) {
    case "0": return "Paid";
    case "1032": return "The customer cancelled the M-Pesa prompt";
    case "1037": return "The customer's phone could not be reached. Check it is on and try again.";
    case "1": return "The customer does not have enough money in M-Pesa";
    case "2001": return "The customer entered the wrong M-Pesa PIN";
    case "1019": return "The M-Pesa prompt expired. Try again.";
    case "1001": return "The customer has another M-Pesa prompt open. Wait a moment and try again.";
    default: return desc || "M-Pesa payment failed";
  }
}

/**
 * C2B: tells Safaricom where to send payments made straight to the till or paybill.
 * Safaricom refuses addresses containing words like "mpesa" or "safaricom".
 */
export async function registerC2bUrls(cfg: MpesaConfig, confirmationUrl: string, validationUrl: string) {
  const res = await post<{ ResponseCode?: string; ResponseDescription?: string; errorMessage?: string }>(
    cfg,
    "/mpesa/c2b/v2/registerurl",
    { ShortCode: cfg.shortcode, ResponseType: "Completed", ConfirmationURL: confirmationUrl, ValidationURL: validationUrl },
  );
  const ok = res.ResponseCode === "0" || res.ResponseCode === "00000000" || /success/i.test(res.ResponseDescription ?? "");
  if (!ok) throw new MpesaError(res.ResponseDescription || res.errorMessage || "Safaricom did not accept the address");
  return res;
}

export type C2bConfirmation = {
  TransactionType?: string;
  TransID?: string;
  TransTime?: string;
  TransAmount?: string | number;
  BusinessShortCode?: string;
  BillRefNumber?: string;
  MSISDN?: string;
  FirstName?: string;
  MiddleName?: string;
  LastName?: string;
};

export function parseC2b(body: C2bConfirmation | null) {
  if (!body?.TransID) return null;
  const amount = Number(body.TransAmount);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const name = [body.FirstName, body.MiddleName, body.LastName]
    .map((n) => (n ?? "").trim())
    .filter(Boolean)
    .join(" ");
  return {
    transId: String(body.TransID).trim().toUpperCase().slice(0, 32),
    amountCents: Math.round(amount * 100),
    payerName: name ? name.toUpperCase().slice(0, 120) : null,
    phone: body.MSISDN ? String(body.MSISDN).slice(0, 80) : null,
    billRef: body.BillRefNumber ? String(body.BillRefNumber).slice(0, 40) : null,
    transTime: body.TransTime ? String(body.TransTime).slice(0, 20) : null,
  };
}
