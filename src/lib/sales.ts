import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { lineTotal, roundQty } from "./money";
import type { Seller } from "./auth";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export class SaleError extends Error {}

export type PricedItem = {
  productId: number;
  name: string;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number;
  lineTotalCents: number;
  taxType: "vat16" | "zero" | "exempt";
};

/**
 * How a sale was paid. An M-Pesa payment can carry `cashCents`: the part the
 * customer paid in cash first (split payment), with M-Pesa covering the rest.
 */
export type Payment =
  | { method: "cash"; tenderedCents: number }
  | {
      method: "mpesa";
      reference: string | null;
      phone?: string | null;
      manual: boolean;
      payerName?: string | null;
      cashCents?: number;
    };

/**
 * For a split payment: checks the cash part and returns what M-Pesa must cover,
 * rounded up to whole shillings (M-Pesa only takes whole shillings).
 */
export function mpesaDueCents(totalCents: number, cashCents = 0) {
  const cash = Math.round(Number(cashCents) || 0);
  if (cash < 0) throw new SaleError("Cash given can't be less than 0");
  if (cash > 0 && cash >= totalCents) throw new SaleError("The cash covers the whole total. Use the Cash tab instead.");
  return Math.ceil((totalCents - cash) / 100) * 100;
}

function mergeLines(lines: { productId: number; quantity: number }[]) {
  const wanted = new Map<number, number>();
  for (const l of lines) {
    const q = roundQty(Number(l.quantity));
    if (!Number.isInteger(l.productId) || !(q > 0)) throw new SaleError("Invalid item in cart");
    wanted.set(l.productId, roundQty((wanted.get(l.productId) ?? 0) + q));
  }
  if (wanted.size === 0) throw new SaleError("The cart is empty");
  return wanted;
}

/**
 * Prices a cart from the database (never from the browser).
 * `priceOverrides` is only used for sales made offline, where the customer
 * already paid the price the till showed at the time.
 */
export async function priceCart(
  ownerId: number,
  lines: { productId: number; quantity: number }[],
  priceOverrides?: Map<number, number>,
  tx: Tx | typeof db = db,
) {
  const wanted = mergeLines(lines);
  const products = await tx
    .select()
    .from(schema.products)
    .where(and(eq(schema.products.ownerId, ownerId), inArray(schema.products.id, [...wanted.keys()])));
  if (products.length !== wanted.size) throw new SaleError("Some items are no longer available");
  const items: PricedItem[] = products.map((p) => {
    if (!p.active && !priceOverrides) throw new SaleError(`${p.name} is no longer sold`);
    const quantity = wanted.get(p.id)!;
    const unitPriceCents = priceOverrides?.get(p.id) ?? p.priceCents;
    return {
      productId: p.id,
      name: p.name,
      quantity,
      unitPriceCents,
      unitCostCents: p.costCents,
      lineTotalCents: lineTotal(quantity, unitPriceCents),
      taxType: p.taxType,
    };
  });
  return { items, totalCents: items.reduce((s, i) => s + i.lineTotalCents, 0) };
}

/** Saves a priced sale inside an open transaction: receipt number, items, payment, stock. */
export async function saveSaleTx(
  tx: Tx,
  seller: Seller,
  items: PricedItem[],
  payment: Payment,
  opts: { clientId?: string; createdAt?: Date } = {},
) {
  const totalCents = items.reduce((s, i) => s + i.lineTotalCents, 0);
  const paidCents = payment.method === "cash" ? payment.tenderedCents : totalCents;
  if (paidCents < totalCents) throw new SaleError("Cash given is less than the total");
  const splitCash = payment.method === "mpesa" ? Math.round(payment.cashCents ?? 0) : 0;
  if (splitCash) mpesaDueCents(totalCents, splitCash);

  const [shop] = await tx
    .select({
      next: schema.shops.nextReceiptNo,
      etims: schema.shops.etimsEnabled,
      etimsNext: schema.shops.etimsNextInvoiceNo,
    })
    .from(schema.shops)
    .where(eq(schema.shops.id, seller.shopId))
    .for("update");
  const receiptNo = shop.next;
  await tx
    .update(schema.shops)
    .set({ nextReceiptNo: receiptNo + 1, ...(shop.etims ? { etimsNextInvoiceNo: shop.etimsNext + 1 } : {}) })
    .where(eq(schema.shops.id, seller.shopId));

  const [res] = await tx.insert(schema.sales).values({
    shopId: seller.shopId,
    receiptNo,
    staffId: seller.staffId,
    sellerName: seller.name,
    shiftId: seller.shiftId ?? null,
    subtotalCents: totalCents,
    totalCents,
    paidCents,
    changeCents: paidCents - totalCents,
    clientId: opts.clientId ?? null,
    ...(shop.etims ? { etimsStatus: "pending" as const, etimsInvoiceNo: shop.etimsNext } : {}),
    ...(opts.createdAt ? { createdAt: opts.createdAt } : {}),
  });
  const saleId = res.insertId;

  await tx.insert(schema.saleItems).values(items.map((i) => ({ ...i, saleId })));
  // One row per way of paying. A split sale has a cash row and an M-Pesa row that add up to the total.
  await tx.insert(schema.payments).values([
    ...(splitCash ? [{ saleId, method: "cash" as const, amountCents: splitCash }] : []),
    {
      saleId,
      method: payment.method,
      amountCents: totalCents - splitCash,
      reference: payment.method === "mpesa" ? payment.reference : null,
      phone: payment.method === "mpesa" ? payment.phone ?? null : null,
      manual: payment.method === "mpesa" ? payment.manual : false,
      payerName: payment.method === "mpesa" ? payment.payerName ?? null : null,
    },
  ]);

  for (const i of items) {
    await tx
      .insert(schema.stock)
      .values({ shopId: seller.shopId, productId: i.productId, quantity: -i.quantity })
      .onDuplicateKeyUpdate({ set: { quantity: sql`${schema.stock.quantity} - ${i.quantity}` } });
  }
  await tx.insert(schema.stockMovements).values(
    items.map((i) => ({
      shopId: seller.shopId,
      productId: i.productId,
      change: -i.quantity,
      reason: "sale" as const,
      saleId,
      byName: seller.name,
    })),
  );

  return { saleId, receiptNo, totalCents, changeCents: paidCents - totalCents };
}

/** Prices and saves a sale paid in cash, or with an M-Pesa code typed by the cashier. */
export async function createSale(
  seller: Seller,
  input: {
    lines: { productId: number; quantity: number }[];
    payment: Payment;
    clientId?: string;
    createdAt?: Date;
    priceOverrides?: Map<number, number>;
  },
) {
  return db.transaction(async (tx) => {
    if (input.clientId) {
      const [dupe] = await tx
        .select()
        .from(schema.sales)
        .where(and(eq(schema.sales.shopId, seller.shopId), eq(schema.sales.clientId, input.clientId)));
      if (dupe) {
        return { saleId: dupe.id, receiptNo: dupe.receiptNo, totalCents: dupe.totalCents, changeCents: dupe.changeCents };
      }
    }
    const { items } = await priceCart(seller.ownerId, input.lines, input.priceOverrides, tx);
    return saveSaleTx(tx, seller, items, input.payment, { clientId: input.clientId, createdAt: input.createdAt });
  });
}

/** Kept for older callers and tests. */
export function createCashSale(
  seller: Seller,
  input: { lines: { productId: number; quantity: number }[]; cashTenderedCents: number },
) {
  return createSale(seller, { lines: input.lines, payment: { method: "cash", tenderedCents: input.cashTenderedCents } });
}

/** Voids a whole sale: marks it voided and puts the stock back. */
export async function voidSale(shopId: number, saleId: number, byName: string, reason: string) {
  return db.transaction(async (tx) => {
    const [sale] = await tx
      .select()
      .from(schema.sales)
      .where(and(eq(schema.sales.id, saleId), eq(schema.sales.shopId, shopId)))
      .for("update");
    if (!sale) throw new SaleError("Sale not found");
    if (sale.status === "voided") throw new SaleError("This sale is already voided");
    const items = await tx.select().from(schema.saleItems).where(eq(schema.saleItems.saleId, saleId));

    // A sale already reported to KRA needs a credit note, with its own invoice number.
    let credit = {};
    if (sale.etimsStatus !== "none") {
      const [shop] = await tx
        .select({ next: schema.shops.etimsNextInvoiceNo })
        .from(schema.shops)
        .where(eq(schema.shops.id, shopId))
        .for("update");
      await tx.update(schema.shops).set({ etimsNextInvoiceNo: shop.next + 1 }).where(eq(schema.shops.id, shopId));
      credit = { etimsVoidStatus: "pending" as const, etimsCreditInvoiceNo: shop.next };
    }
    await tx
      .update(schema.sales)
      .set({ status: "voided", voidedAt: new Date(), voidedBy: byName, voidReason: reason, ...credit })
      .where(eq(schema.sales.id, saleId));
    for (const i of items) {
      await tx
        .insert(schema.stock)
        .values({ shopId, productId: i.productId, quantity: i.quantity })
        .onDuplicateKeyUpdate({ set: { quantity: sql`${schema.stock.quantity} + ${i.quantity}` } });
    }
    if (items.length) {
      await tx.insert(schema.stockMovements).values(
        items.map((i) => ({
          shopId,
          productId: i.productId,
          change: i.quantity,
          reason: "void" as const,
          saleId,
          note: reason,
          byName,
        })),
      );
    }
    return sale;
  });
}

/** Changes stock for one product at a shop and records why. */
export async function changeStock(opts: {
  shopId: number;
  productId: number;
  change: number;
  reason: "receive" | "adjust";
  note?: string;
  byName: string;
}) {
  const change = roundQty(opts.change);
  if (!Number.isFinite(change) || change === 0) return;
  await db.transaction(async (tx) => {
    await tx
      .insert(schema.stock)
      .values({ shopId: opts.shopId, productId: opts.productId, quantity: change })
      .onDuplicateKeyUpdate({ set: { quantity: sql`${schema.stock.quantity} + ${change}` } });
    await tx.insert(schema.stockMovements).values({
      shopId: opts.shopId,
      productId: opts.productId,
      change,
      reason: opts.reason,
      note: opts.note,
      byName: opts.byName,
    });
  });
}
