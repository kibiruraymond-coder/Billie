import "server-only";
import { and, desc, eq, gte, lt, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";

// Shop days are Nairobi time; the database keeps UTC.
const localDay = sql<string>`date_format(${schema.sales.createdAt} + interval 3 hour, '%Y-%m-%d')`;
const localMonth = sql<string>`date_format(${schema.sales.createdAt} + interval 3 hour, '%Y-%m')`;

/** Every product: how much was sold and received in the range. */
export async function productsSummary(shopId: number, ownerId: number, from: Date, to: Date) {
  const [products, sold, received] = await Promise.all([
    db
      .select({ id: schema.products.id, name: schema.products.name, unit: schema.products.unit, active: schema.products.active, stock: schema.stock.quantity })
      .from(schema.products)
      .leftJoin(schema.stock, and(eq(schema.stock.productId, schema.products.id), eq(schema.stock.shopId, shopId)))
      .where(eq(schema.products.ownerId, ownerId))
      .orderBy(schema.products.name),
    db
      .select({
        productId: schema.saleItems.productId,
        qty: sql<string>`sum(${schema.saleItems.quantity})`,
        salesCents: sql<string>`sum(${schema.saleItems.lineTotalCents})`,
        costCents: sql<string>`sum(round(${schema.saleItems.unitCostCents} * ${schema.saleItems.quantity}))`,
      })
      .from(schema.saleItems)
      .innerJoin(schema.sales, eq(schema.sales.id, schema.saleItems.saleId))
      .where(and(eq(schema.sales.shopId, shopId), eq(schema.sales.status, "completed"), gte(schema.sales.createdAt, from), lt(schema.sales.createdAt, to)))
      .groupBy(schema.saleItems.productId),
    db
      .select({
        productId: schema.stockMovements.productId,
        qty: sql<string>`sum(${schema.stockMovements.change})`,
        costCents: sql<string>`sum(round(coalesce(${schema.stockMovements.unitCostCents}, 0) * ${schema.stockMovements.change}))`,
      })
      .from(schema.stockMovements)
      .where(
        and(
          eq(schema.stockMovements.shopId, shopId),
          eq(schema.stockMovements.reason, "receive"),
          gte(schema.stockMovements.createdAt, from),
          lt(schema.stockMovements.createdAt, to),
        ),
      )
      .groupBy(schema.stockMovements.productId),
  ]);
  const s = new Map(sold.map((r) => [r.productId, r]));
  const rc = new Map(received.map((r) => [r.productId, r]));
  return products
    .map((p) => {
      const a = s.get(p.id);
      const b = rc.get(p.id);
      return {
        ...p,
        stock: Number(p.stock ?? 0),
        qtySold: Number(a?.qty ?? 0),
        salesCents: Number(a?.salesCents ?? 0),
        profitCents: Number(a?.salesCents ?? 0) - Number(a?.costCents ?? 0),
        qtyReceived: Number(b?.qty ?? 0),
        receivedCents: Number(b?.costCents ?? 0),
      };
    })
    .filter((p) => p.active || p.qtySold || p.qtyReceived);
}

export type TimelineEntry = {
  at: Date;
  kind: "receive" | "adjust" | "void" | "name" | "price" | "cost" | "barcode" | "active";
  change?: number;
  unitCostCents?: number | null;
  oldValue?: string | null;
  newValue?: string | null;
  note?: string | null;
  byName: string;
  orderId?: number | null;
};

/** One product: sold per day or month, and every delivery, count and edit in the range. */
export async function productDetail(shopId: number, ownerId: number, productId: number, from: Date, to: Date, group: "day" | "month") {
  const [product] = await db
    .select({ p: schema.products, stock: schema.stock.quantity })
    .from(schema.products)
    .leftJoin(schema.stock, and(eq(schema.stock.productId, schema.products.id), eq(schema.stock.shopId, shopId)))
    .where(and(eq(schema.products.id, productId), eq(schema.products.ownerId, ownerId)));
  if (!product) return null;
  const period = group === "day" ? localDay : localMonth;
  const inRange = and(eq(schema.sales.shopId, shopId), eq(schema.sales.status, "completed"), gte(schema.sales.createdAt, from), lt(schema.sales.createdAt, to));
  const [byPeriod, moves, changes] = await Promise.all([
    db
      .select({
        period,
        qty: sql<string>`sum(${schema.saleItems.quantity})`,
        salesCents: sql<string>`sum(${schema.saleItems.lineTotalCents})`,
        costCents: sql<string>`sum(round(${schema.saleItems.unitCostCents} * ${schema.saleItems.quantity}))`,
        receipts: sql<string>`count(distinct ${schema.sales.id})`,
      })
      .from(schema.saleItems)
      .innerJoin(schema.sales, eq(schema.sales.id, schema.saleItems.saleId))
      .where(and(inRange, eq(schema.saleItems.productId, productId)))
      .groupBy(period)
      .orderBy(period),
    db
      .select()
      .from(schema.stockMovements)
      .where(
        and(
          eq(schema.stockMovements.shopId, shopId),
          eq(schema.stockMovements.productId, productId),
          ne(schema.stockMovements.reason, "sale"),
          gte(schema.stockMovements.createdAt, from),
          lt(schema.stockMovements.createdAt, to),
        ),
      )
      .orderBy(desc(schema.stockMovements.id))
      .limit(500),
    db
      .select()
      .from(schema.productChanges)
      .where(
        and(
          eq(schema.productChanges.productId, productId),
          eq(schema.productChanges.ownerId, ownerId),
          gte(schema.productChanges.createdAt, from),
          lt(schema.productChanges.createdAt, to),
        ),
      )
      .orderBy(desc(schema.productChanges.id))
      .limit(500),
  ]);
  const timeline: TimelineEntry[] = [
    ...moves.map((m) => ({
      at: m.createdAt,
      kind: m.reason as "receive" | "adjust" | "void",
      change: Number(m.change),
      unitCostCents: m.unitCostCents,
      note: m.note,
      byName: m.byName,
      orderId: m.purchaseOrderId,
    })),
    ...changes.map((c) => ({ at: c.createdAt, kind: c.field, oldValue: c.oldValue, newValue: c.newValue, byName: c.byName })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const rows = byPeriod.map((r) => ({
    period: r.period,
    qty: Number(r.qty),
    salesCents: Number(r.salesCents),
    profitCents: Number(r.salesCents) - Number(r.costCents),
    receipts: Number(r.receipts),
  }));
  return { product: product.p, stock: Number(product.stock ?? 0), rows, timeline };
}
