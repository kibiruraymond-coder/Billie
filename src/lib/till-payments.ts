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
        `${e.message}. Another address is saved for ${shop.mpesaShortcode}, so payments may be going there and not to Billie. ` +
          "On the Safaricom developer portal, open Self Service, then URL Management, delete the old address, and press Connect again here.",
      );
    }
  }
  await db
    .update(schema.shops)
    .set({ c2bRegisteredAt: new Date(), c2bRegisteredUrl: urls.confirmation.slice(0, 255), c2bRegisteredFor: connectionKey(shop) })
    .where(eq(schema.shops.id, shop.id));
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
