import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { duplicateKey } from "@/lib/product-match";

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

/** Groups of product ids that are the same product saved more than once, oldest first. */
export async function findDuplicates(ownerId: number) {
  const rows = await db
    .select({
      id: schema.products.id,
      name: schema.products.name,
      barcode: schema.products.barcode,
      priceCents: schema.products.priceCents,
      unit: schema.products.unit,
    })
    .from(schema.products)
    .where(and(eq(schema.products.ownerId, ownerId), isNull(schema.products.deletedAt)))
    .orderBy(schema.products.id);
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    const k = duplicateKey(r);
    groups.set(k, [...(groups.get(k) ?? []), r.id]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

const isImport = and(eq(schema.stockMovements.reason, "receive"), eq(schema.stockMovements.note, "Import"));

/**
 * Joins every product that was saved more than once (e.g. a file imported twice)
 * back into the oldest copy. Sales, stock history and KRA item codes move to the
 * kept product. Stock: the imported amount is counted once, and every sale or
 * change made on either copy is kept, so the count is what is really on the shelf.
 */
export async function mergeDuplicates(ownerId: number) {
  const groups = await findDuplicates(ownerId);
  let merged = 0;
  for (const [keepId, ...dupIds] of groups) {
    await db.transaction(async (tx) => {
      for (const dupId of dupIds) {
        const [keep] = await tx.select().from(schema.products).where(eq(schema.products.id, keepId));
        const [dup] = await tx.select().from(schema.products).where(eq(schema.products.id, dupId));
        if (!keep || !dup || dup.ownerId !== ownerId) continue;

        // Keep details the kept copy is missing.
        const fill: Partial<typeof schema.products.$inferInsert> = {};
        if (!keep.costCents && dup.costCents) fill.costCents = dup.costCents;
        if (!keep.categoryId && dup.categoryId) fill.categoryId = dup.categoryId;
        if (!keep.kraItemClass && dup.kraItemClass) fill.kraItemClass = dup.kraItemClass;
        if (!keep.active && dup.active) fill.active = true;
        if (Object.keys(fill).length) await tx.update(schema.products).set(fill).where(eq(schema.products.id, keepId));

        // Stock, shop by shop.
        const dupStock = await tx.select().from(schema.stock).where(eq(schema.stock.productId, dupId));
        for (const s of dupStock) {
          const [keepImported] = await tx
            .select({ n: sql<number>`count(*)` })
            .from(schema.stockMovements)
            .where(and(eq(schema.stockMovements.shopId, s.shopId), eq(schema.stockMovements.productId, keepId), isImport));
          const [dupImport] = await tx
            .select({ total: sql<string | null>`sum(${schema.stockMovements.change})` })
            .from(schema.stockMovements)
            .where(and(eq(schema.stockMovements.shopId, s.shopId), eq(schema.stockMovements.productId, dupId), isImport));
          const doubleImport = Number(keepImported?.n ?? 0) > 0;
          const add = Math.round((Number(s.quantity) - (doubleImport ? Number(dupImport?.total ?? 0) : 0)) * 1000) / 1000;
          await tx
            .insert(schema.stock)
            .values({ shopId: s.shopId, productId: keepId, quantity: add, lowStockLevel: s.lowStockLevel })
            .onDuplicateKeyUpdate({
              set: {
                quantity: sql`${schema.stock.quantity} + ${add}`,
                lowStockLevel: sql`greatest(${schema.stock.lowStockLevel}, ${s.lowStockLevel})`,
              },
            });
          if (doubleImport) {
            await tx
              .delete(schema.stockMovements)
              .where(and(eq(schema.stockMovements.shopId, s.shopId), eq(schema.stockMovements.productId, dupId), isImport));
          }
        }
        await tx.update(schema.stockMovements).set({ productId: keepId }).where(eq(schema.stockMovements.productId, dupId));
        await tx.delete(schema.stock).where(eq(schema.stock.productId, dupId));

        // Past sales now point at the kept product, so reports show one line.
        await tx.update(schema.saleItems).set({ productId: keepId }).where(eq(schema.saleItems.productId, dupId));

        // KRA item codes: keep the kept product's, take the copy's where it has none.
        const keepCodes = await tx.select().from(schema.etimsItems).where(eq(schema.etimsItems.productId, keepId));
        const haveShop = new Set(keepCodes.map((c) => c.shopId));
        const dupCodes = await tx.select().from(schema.etimsItems).where(eq(schema.etimsItems.productId, dupId));
        await tx.delete(schema.etimsItems).where(eq(schema.etimsItems.productId, dupId));
        const moved = dupCodes.filter((c) => !haveShop.has(c.shopId)).map((c) => ({ ...c, productId: keepId }));
        if (moved.length) await tx.insert(schema.etimsItems).values(moved);

        await tx.delete(schema.products).where(eq(schema.products.id, dupId));
        merged++;
      }
    });
  }
  return { products: groups.length, removed: merged };
}
