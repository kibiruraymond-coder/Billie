import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { lineTotal, roundQty } from "./money";
import type { Seller } from "./auth";

export type SaleInput = {
  lines: { productId: number; quantity: number }[];
  cashTenderedCents: number;
};

export class SaleError extends Error {}

/**
 * Records a cash sale in one transaction: prices come from the database (never
 * the browser), stock goes down, and the shop's next receipt number is taken.
 * Stock may go below zero, because shops often sell items before recording them.
 */
export async function createCashSale(seller: Seller, input: SaleInput) {
  const wanted = new Map<number, number>();
  for (const l of input.lines) {
    const q = roundQty(Number(l.quantity));
    if (!Number.isInteger(l.productId) || !(q > 0)) throw new SaleError("Invalid item in cart");
    wanted.set(l.productId, roundQty((wanted.get(l.productId) ?? 0) + q));
  }
  if (wanted.size === 0) throw new SaleError("The cart is empty");

  return db.transaction(async (tx) => {
    const products = await tx
      .select()
      .from(schema.products)
      .where(
        and(
          eq(schema.products.ownerId, seller.ownerId),
          inArray(schema.products.id, [...wanted.keys()]),
        ),
      );
    if (products.length !== wanted.size) throw new SaleError("Some items are no longer available");

    const items = products.map((p) => {
      if (!p.active) throw new SaleError(`${p.name} is no longer sold`);
      const quantity = wanted.get(p.id)!;
      return {
        productId: p.id,
        name: p.name,
        quantity,
        unitPriceCents: p.priceCents,
        unitCostCents: p.costCents,
        lineTotalCents: lineTotal(quantity, p.priceCents),
        taxType: p.taxType,
      };
    });
    const totalCents = items.reduce((s, i) => s + i.lineTotalCents, 0);
    if (input.cashTenderedCents < totalCents) throw new SaleError("Cash given is less than the total");

    const [shop] = await tx
      .select({ next: schema.shops.nextReceiptNo })
      .from(schema.shops)
      .where(eq(schema.shops.id, seller.shopId))
      .for("update");
    const receiptNo = shop.next;
    await tx
      .update(schema.shops)
      .set({ nextReceiptNo: receiptNo + 1 })
      .where(eq(schema.shops.id, seller.shopId));

    const [res] = await tx.insert(schema.sales).values({
      shopId: seller.shopId,
      receiptNo,
      staffId: seller.staffId,
      sellerName: seller.name,
      subtotalCents: totalCents,
      totalCents,
      paidCents: input.cashTenderedCents,
      changeCents: input.cashTenderedCents - totalCents,
    });
    const saleId = res.insertId;

    await tx.insert(schema.saleItems).values(items.map((i) => ({ ...i, saleId })));
    await tx.insert(schema.payments).values({ saleId, method: "cash", amountCents: totalCents });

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

    return { saleId, receiptNo, totalCents, changeCents: input.cashTenderedCents - totalCents };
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
