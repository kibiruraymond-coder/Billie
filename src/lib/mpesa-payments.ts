import "server-only";
import { createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Seller } from "./auth";
import { decrypt } from "./crypto";
import { MpesaError, resultMessage, stkPush, stkQuery, type MpesaConfig } from "./mpesa";
import { mpesaDueCents, priceCart, saveSaleTx, SaleError, type PricedItem } from "./sales";

type Shop = typeof schema.shops.$inferSelect;

export function shopMpesaConfig(shop: Shop): MpesaConfig | null {
  if (!shop.mpesaEnabled || !shop.mpesaShortcode || !shop.mpesaConsumerKeyEnc || !shop.mpesaConsumerSecretEnc || !shop.mpesaPasskeyEnc) {
    return null;
  }
  return {
    env: shop.mpesaEnv,
    type: shop.mpesaType,
    shortcode: shop.mpesaShortcode,
    tillNumber: shop.mpesaTillNumber,
    consumerKey: decrypt(shop.mpesaConsumerKeyEnc),
    consumerSecret: decrypt(shop.mpesaConsumerSecretEnc),
    passkey: decrypt(shop.mpesaPasskeyEnc),
  };
}

/** Secret path segment so only Safaricom (who we gave the URL to) can post results. */
export function callbackToken() {
  const secret = process.env.SECRETS_KEY || process.env.SESSION_SECRET || "";
  return createHmac("sha256", secret).update("mpesa-callback").digest("hex").slice(0, 32);
}

export function callbackUrl() {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}/api/mpesa/callback/${callbackToken()}`;
}

async function getShop(shopId: number) {
  const [shop] = await db.select().from(schema.shops).where(eq(schema.shops.id, shopId));
  return shop;
}

/** Sends the PIN prompt to the customer's phone. */
export async function startMpesaPayment(
  seller: Seller,
  lines: { productId: number; quantity: number }[],
  phone: string,
  /** Cash the customer already gave; the prompt asks only for the rest. */
  cashCents = 0,
) {
  const shop = await getShop(seller.shopId);
  const cfg = shop && shopMpesaConfig(shop);
  if (!cfg) throw new SaleError("M-Pesa is not set up for this shop yet. The owner can add it in Shop settings.");
  const { items, totalCents } = await priceCart(seller.ownerId, lines);
  const cash = Math.round(Number(cashCents) || 0);
  // M-Pesa only takes whole shillings.
  const amount = mpesaDueCents(totalCents, cash) / 100;
  try {
    const r = await stkPush(cfg, {
      phone,
      amount,
      reference: shop.name.replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "Billie",
      description: "Shop payment",
      callbackUrl: callbackUrl(),
    });
    const [res] = await db.insert(schema.mpesaRequests).values({
      shopId: seller.shopId,
      checkoutRequestId: r.checkoutRequestId,
      merchantRequestId: r.merchantRequestId,
      phone,
      amountCents: amount * 100,
      cashCents: cash,
      cartJson: JSON.stringify(items),
      sellerJson: JSON.stringify(seller),
    });
    return { requestId: res.insertId, amountCents: amount * 100 };
  } catch (e) {
    if (e instanceof MpesaError) throw new SaleError(e.message);
    throw e;
  }
}

/**
 * Records the result of a payment (from Safaricom's callback or our own status check).
 * Safe to call more than once: the sale is only saved the first time.
 */
export async function settleMpesa(
  checkoutRequestId: string,
  result: { resultCode: number; resultDesc?: string; receiptNumber?: string; amount?: number },
) {
  return db.transaction(async (tx) => {
    const [req] = await tx
      .select()
      .from(schema.mpesaRequests)
      .where(eq(schema.mpesaRequests.checkoutRequestId, checkoutRequestId))
      .for("update");
    if (!req || req.status !== "pending") return req ?? null;

    if (result.resultCode !== 0) {
      await tx
        .update(schema.mpesaRequests)
        .set({ status: "failed", resultCode: String(result.resultCode), resultDesc: result.resultDesc ?? null })
        .where(eq(schema.mpesaRequests.id, req.id));
      return { ...req, status: "failed" as const, resultCode: String(result.resultCode), resultDesc: result.resultDesc ?? null };
    }
    if (result.amount !== undefined && Math.round(result.amount * 100) < req.amountCents) {
      await tx
        .update(schema.mpesaRequests)
        .set({ status: "failed", resultCode: "amount", resultDesc: `Paid ${result.amount}, expected ${req.amountCents / 100}` })
        .where(eq(schema.mpesaRequests.id, req.id));
      return { ...req, status: "failed" as const, resultCode: "amount", resultDesc: "Amount paid does not match" };
    }

    const seller = JSON.parse(req.sellerJson) as Seller;
    const items = JSON.parse(req.cartJson) as PricedItem[];
    const sale = await saveSaleTx(tx, seller, items, {
      method: "mpesa",
      reference: result.receiptNumber ?? null,
      phone: req.phone,
      manual: false,
      cashCents: req.cashCents,
    });
    await tx
      .update(schema.mpesaRequests)
      .set({ status: "paid", resultCode: "0", resultDesc: result.resultDesc ?? null, receiptNumber: result.receiptNumber ?? null, saleId: sale.saleId })
      .where(eq(schema.mpesaRequests.id, req.id));
    return { ...req, status: "paid" as const, saleId: sale.saleId, receiptNumber: result.receiptNumber ?? null };
  });
}

export type MpesaStatus =
  | { status: "pending" }
  | { status: "paid"; saleId: number; receiptNo: number; totalCents: number; mpesaCode: string | null; cashCents: number }
  | { status: "failed"; message: string };

/** The till asks this every few seconds while the customer is paying. */
export async function checkMpesaPayment(seller: Seller, requestId: number): Promise<MpesaStatus> {
  const [req] = await db
    .select()
    .from(schema.mpesaRequests)
    .where(and(eq(schema.mpesaRequests.id, requestId), eq(schema.mpesaRequests.shopId, seller.shopId)));
  if (!req) return { status: "failed", message: "Payment not found" };

  let current: { status: string; saleId?: number | null; resultCode?: string | null; resultDesc?: string | null; receiptNumber?: string | null } = req;

  // If Safaricom's callback hasn't arrived after 15 seconds, ask them directly.
  if (req.status === "pending" && Date.now() - req.createdAt.getTime() > 15_000) {
    const shop = await getShop(seller.shopId);
    const cfg = shop && shopMpesaConfig(shop);
    if (cfg) {
      try {
        const q = await stkQuery(cfg, req.checkoutRequestId);
        if (q.ResultCode !== undefined && q.ResultCode !== null && q.ResultCode !== "") {
          const settled = await settleMpesa(req.checkoutRequestId, {
            resultCode: Number(q.ResultCode),
            resultDesc: q.ResultDesc,
          });
          if (settled) current = settled;
        }
      } catch {
        // Still processing on Safaricom's side; keep waiting.
      }
    }
    // Give up after 2 minutes so the cashier can try again.
    if (current.status === "pending" && Date.now() - req.createdAt.getTime() > 120_000) {
      const settled = await settleMpesa(req.checkoutRequestId, { resultCode: 1019, resultDesc: "Timed out" });
      if (settled) current = settled;
    }
  }

  if (current.status === "paid" && current.saleId) {
    const [sale] = await db.select().from(schema.sales).where(eq(schema.sales.id, current.saleId));
    return {
      status: "paid",
      saleId: sale.id,
      receiptNo: sale.receiptNo,
      totalCents: sale.totalCents,
      mpesaCode: current.receiptNumber ?? null,
      cashCents: req.cashCents,
    };
  }
  if (current.status === "failed") {
    return { status: "failed", message: resultMessage(current.resultCode ?? "", current.resultDesc ?? undefined) };
  }
  return { status: "pending" };
}
