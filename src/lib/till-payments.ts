import "server-only";
import { payerLabel } from "./payer";
import { createHmac } from "node:crypto";
import { and, desc, eq, gte, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Seller } from "./auth";
import { MpesaError, parseC2b, registerC2bUrls, type C2bConfirmation } from "./mpesa";
import { shopMpesaConfig } from "./mpesa-payments";
import { connectionKey, sameShortcode } from "./till-connection";
import { mpesaDueCents, priceCart, saveSaleTx, SaleError } from "./sales";

// Payments customers make straight to the till or paybill (Safaricom C2B).

/** Secret path segment per shop, so only Safaricom (who we gave the address to) can post payments. */
export function c2bToken(shopId: number) {
  const secret = process.env.SECRETS_KEY || process.env.SESSION_SECRET || "";
  return createHmac("sha256", secret).update(`c2b:${shopId}`).digest("hex").slice(0, 32);
}

/** Safaricom rejects addresses containing "mpesa", so these live under /api/pay. */
export function c2bUrls(shopId: number) {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  const root = `${base}/api/pay/c2b/${shopId}/${c2bToken(shopId)}`;
  return { confirmation: `${root}/confirm`, validation: `${root}/validate` };
}

/** Gives Safaricom this shop's address. Needs the shop's M-Pesa keys to be saved. */
export async function registerTillPayments(shop: typeof schema.shops.$inferSelect) {
  const cfg = shopMpesaConfig(shop);
  if (!cfg) throw new SaleError("Save and switch on the M-Pesa settings above first");
  const urls = c2bUrls(shop.id);
  try {
    await registerC2bUrls(cfg, urls.confirmation, urls.validation);
  } catch (e) {
    if (!(e instanceof MpesaError)) throw e;
    if (!/already registered/i.test(e.message)) throw new SaleError(e.message);
    // Safaricom keeps one address per store number. It is only fine if that address is the one we gave it.
    const ours = shop.c2bRegisteredUrl === urls.confirmation.slice(0, 255) && sameShortcode(shop.c2bRegisteredFor, connectionKey(shop));
    if (!ours) {
      throw new SaleError(
        `${e.message}. Safaricom already has an address for ${shop.mpesaShortcode}. On the Safaricom developer portal, open Self Service, then ` +
          `URL Management, and look at the Confirmation address. If it is ${urls.confirmation} it is already right: leave it. ` +
          "Only if it is different, delete it there and press Connect again here.",
      );
    }
  }
  await db
    .update(schema.shops)
    .set({ c2bRegisteredAt: new Date(), c2bRegisteredUrl: urls.confirmation.slice(0, 255), c2bRegisteredFor: connectionKey(shop) })
    .where(eq(schema.shops.id, shop.id));
}

/**
 * Calls the shop's own address from outside, the way Safaricom does (no browser, no cookies), to catch a host or
 * firewall that turns such calls away. Uses "validate", which never saves anything. Null when it gets through.
 */
export async function tillAddressProblem(shopId: number): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(c2bUrls(shopId).validation, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return "Billie's web address could not be reached from outside, so Safaricom cannot deliver payments. Check that the APP_URL setting is right and the site is up.";
  }
  const body = (await res.json().catch(() => null)) as { ResultCode?: number } | null;
  if (res.status === 200 && body?.ResultCode === 0) return null;
  if (res.status === 404) return "Billie's web address (APP_URL) does not lead to this Billie, so Safaricom cannot deliver payments.";
  if (res.status !== 403 && res.status !== 429 && res.status !== 503) {
    return `Billie's web address gave an unexpected answer (${res.status}), so Safaricom may not be able to deliver payments. Check that APP_URL is the exact address Billie opens on.`;
  }
  const blocked = `The web host is turning away calls that do not come from a browser (error ${res.status}), which blocks Safaricom, so payments cannot reach Billie.`;
  // Hostinger does not let sites on its free temporary address change this.
  return new URL(c2bUrls(shopId).validation).hostname.endsWith(".hostingersite.com")
    ? `${blocked} This cannot be turned off on a temporary hostingersite.com address: Billie needs to move to its own domain first.`
    : `${blocked} In Hostinger, open Websites, Manage site, Performance, CDN, and press Disable. Wait 5 minutes and check again.`;
}

/** When a payment to the till last reached Billie, if ever. */
export async function lastTillPaymentAt(shopId: number) {
  const [row] = await db
    .select({ at: schema.mpesaTillPayments.createdAt })
    .from(schema.mpesaTillPayments)
    .where(eq(schema.mpesaTillPayments.shopId, shopId))
    .orderBy(desc(schema.mpesaTillPayments.createdAt))
    .limit(1);
  return row?.at ?? null;
}

/** Saves a payment Safaricom told us about. Safe to receive twice. */
export async function recordTillPayment(shopId: number, body: C2bConfirmation | null) {
  const p = parseC2b(body);
  if (!p) return null;
  await db.insert(schema.mpesaTillPayments).values({ shopId, ...p }).onDuplicateKeyUpdate({ set: { transId: p.transId } });
  return p;
}

/**
 * Till payments from the last `hours` hours, newest first, including ones already used
 * for a sale (so a cashier can search everything that came in today).
 */
export async function recentTillPayments(shopId: number, hours = 24) {
  const rows = await db
    .select({
      id: schema.mpesaTillPayments.id,
      transId: schema.mpesaTillPayments.transId,
      amountCents: schema.mpesaTillPayments.amountCents,
      payerName: schema.mpesaTillPayments.payerName,
      phone: schema.mpesaTillPayments.phone,
      saleId: schema.mpesaTillPayments.saleId,
      receiptNo: schema.sales.receiptNo,
      createdAt: schema.mpesaTillPayments.createdAt,
    })
    .from(schema.mpesaTillPayments)
    .leftJoin(schema.sales, eq(schema.sales.id, schema.mpesaTillPayments.saleId))
    .where(and(eq(schema.mpesaTillPayments.shopId, shopId), gte(schema.mpesaTillPayments.createdAt, new Date(Date.now() - hours * 3600_000))))
    .orderBy(desc(schema.mpesaTillPayments.id))
    .limit(500);
  return rows.map((r) => ({
    id: r.id,
    transId: r.transId,
    amountCents: r.amountCents,
    payerName: r.payerName,
    who: payerLabel(r.payerName, r.phone),
    used: r.saleId !== null,
    receiptNo: r.receiptNo,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** Recent till payments not yet used for a sale, newest first. */
export async function unclaimedTillPayments(shopId: number, sinceMinutes = 60) {
  const rows = await db
    .select({
      id: schema.mpesaTillPayments.id,
      transId: schema.mpesaTillPayments.transId,
      amountCents: schema.mpesaTillPayments.amountCents,
      payerName: schema.mpesaTillPayments.payerName,
      createdAt: schema.mpesaTillPayments.createdAt,
    })
    .from(schema.mpesaTillPayments)
    .where(
      and(
        eq(schema.mpesaTillPayments.shopId, shopId),
        isNull(schema.mpesaTillPayments.saleId),
        gte(schema.mpesaTillPayments.createdAt, new Date(Date.now() - sinceMinutes * 60_000)),
      ),
    )
    .orderBy(desc(schema.mpesaTillPayments.id))
    .limit(30);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

/**
 * Uses a till payment to pay for the cart. Each payment can only be used once.
 * `cashCents` is cash the customer gave first, when the till payment covers only the rest.
 */
export async function saleFromTillPayment(
  seller: Seller,
  lines: { productId: number; quantity: number }[],
  paymentId: number,
  cashCents = 0,
) {
  return db.transaction(async (tx) => {
    const [pay] = await tx
      .select()
      .from(schema.mpesaTillPayments)
      .where(and(eq(schema.mpesaTillPayments.id, paymentId), eq(schema.mpesaTillPayments.shopId, seller.shopId)))
      .for("update");
    if (!pay) throw new SaleError("Payment not found");
    if (pay.saleId) throw new SaleError("This payment was already used for another sale");
    const { items, totalCents } = await priceCart(seller.ownerId, lines, undefined, tx);
    const cash = Math.round(Number(cashCents) || 0);
    if (pay.amountCents < mpesaDueCents(totalCents, cash)) {
      throw new SaleError(`This payment is KES ${pay.amountCents / 100}, less than ${cash ? "what is left to pay" : "the total"}`);
    }
    const sale = await saveSaleTx(tx, seller, items, {
      method: "mpesa",
      reference: pay.transId,
      phone: pay.phone?.slice(0, 20) ?? null,
      manual: false,
      payerName: pay.payerName,
      cashCents: cash,
    });
    await tx.update(schema.mpesaTillPayments).set({ saleId: sale.saleId }).where(eq(schema.mpesaTillPayments.id, pay.id));
    return { ...sale, mpesaCode: pay.transId, payerName: pay.payerName };
  });
}
