import "server-only";
import { and, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";

export async function salesSummary(shopId: number, from: Date, to?: Date) {
  const before = to ? lt(schema.sales.createdAt, to) : undefined;
  const [row] = await db
    .select({
      count: sql<number>`count(*)`,
      totalCents: sql<number>`coalesce(sum(${schema.sales.totalCents}), 0)`,
    })
    .from(schema.sales)
    .where(and(eq(schema.sales.shopId, shopId), eq(schema.sales.status, "completed"), gte(schema.sales.createdAt, from), before));
  const [cost] = await db
    .select({
      costCents: sql<number>`coalesce(sum(round(${schema.saleItems.unitCostCents} * ${schema.saleItems.quantity})), 0)`,
    })
    .from(schema.saleItems)
    .innerJoin(schema.sales, eq(schema.sales.id, schema.saleItems.saleId))
    .where(and(eq(schema.sales.shopId, shopId), eq(schema.sales.status, "completed"), gte(schema.sales.createdAt, from), before));
  const totalCents = Number(row.totalCents);
  return {
    count: Number(row.count),
    totalCents,
    profitCents: totalCents - Number(cost.costCents),
  };
}

export async function lowStock(shopId: number, ownerId: number) {
  return db
    .select({
      productId: schema.products.id,
      name: schema.products.name,
      unit: schema.products.unit,
      quantity: schema.stock.quantity,
      lowStockLevel: schema.stock.lowStockLevel,
    })
    .from(schema.stock)
    .innerJoin(schema.products, eq(schema.products.id, schema.stock.productId))
    .where(
      and(
        eq(schema.stock.shopId, shopId),
        eq(schema.products.ownerId, ownerId),
        eq(schema.products.active, true),
        lte(schema.stock.quantity, schema.stock.lowStockLevel),
      ),
    )
    .orderBy(schema.stock.quantity)
    .limit(20);
}

export async function bestSellers(shopId: number, from: Date) {
  return db
    .select({
      name: schema.saleItems.name,
      quantity: sql<number>`sum(${schema.saleItems.quantity})`,
      totalCents: sql<number>`sum(${schema.saleItems.lineTotalCents})`,
    })
    .from(schema.saleItems)
    .innerJoin(schema.sales, eq(schema.sales.id, schema.saleItems.saleId))
    .where(and(eq(schema.sales.shopId, shopId), eq(schema.sales.status, "completed"), gte(schema.sales.createdAt, from)))
    .groupBy(schema.saleItems.productId, schema.saleItems.name)
    .orderBy(desc(sql`sum(${schema.saleItems.lineTotalCents})`))
    .limit(5);
}
