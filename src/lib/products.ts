import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";

/**
 * Deletes products. A product that was ever sold is kept in the database but
 * hidden everywhere (so old receipts, reports and KRA records stay right) and its
 * barcode is freed for a new product. A product never sold is removed for good.
 */
export async function deleteProducts(ownerId: number, ids: number[]) {
  const wanted = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 1000);
  if (!wanted.length) return { removed: 0, archived: 0 };
  return db.transaction(async (tx) => {
    const owned = await tx
      .select({ id: schema.products.id })
      .from(schema.products)
      .where(and(eq(schema.products.ownerId, ownerId), inArray(schema.products.id, wanted), isNull(schema.products.deletedAt)));
    const ownedIds = owned.map((p) => p.id);
    if (!ownedIds.length) return { removed: 0, archived: 0 };

    const sold = await tx
      .selectDistinct({ id: schema.saleItems.productId })
      .from(schema.saleItems)
      .where(inArray(schema.saleItems.productId, ownedIds));
    const soldIds = new Set(sold.map((s) => s.id));
    const keep = ownedIds.filter((id) => soldIds.has(id));
    const drop = ownedIds.filter((id) => !soldIds.has(id));

    if (keep.length) {
      await tx
        .update(schema.products)
        .set({ deletedAt: new Date(), active: false, barcode: null })
        .where(inArray(schema.products.id, keep));
    }
    if (drop.length) {
      await tx.delete(schema.stockMovements).where(inArray(schema.stockMovements.productId, drop));
      await tx.delete(schema.stock).where(inArray(schema.stock.productId, drop));
      await tx.delete(schema.etimsItems).where(inArray(schema.etimsItems.productId, drop));
      await tx.delete(schema.products).where(inArray(schema.products.id, drop));
    }
    return { removed: drop.length, archived: keep.length };
  });
}
