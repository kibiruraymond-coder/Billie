import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { roundQty } from "./money";
import { SaleError } from "./sales";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type ReceiveLine = { productId: number; quantity: number; unitCostCents?: number | null };

/** Checks and tidies lines typed by the owner. Throws SaleError with a plain message. */
export function cleanLines(lines: ReceiveLine[]): ReceiveLine[] {
  const out: ReceiveLine[] = [];
  for (const l of lines) {
    const productId = Number(l.productId);
    const quantity = roundQty(Number(l.quantity));
    if (!productId) continue;
    if (!Number.isFinite(quantity) || quantity <= 0) throw new SaleError("Every line needs a quantity above 0");
    let unitCostCents: number | null = null;
    if (l.unitCostCents !== undefined && l.unitCostCents !== null && String(l.unitCostCents) !== "") {
      unitCostCents = Math.round(Number(l.unitCostCents));
      if (!Number.isFinite(unitCostCents) || unitCostCents < 0) throw new SaleError("A buying price can't be negative");
    }
    out.push({ productId, quantity, unitCostCents });
  }
  if (!out.length) throw new SaleError("Add at least one product");
  return out;
}

export function lineTotalCents(l: { quantity: number; unitCostCents?: number | null }) {
  return Math.round(roundQty(l.quantity) * (l.unitCostCents ?? 0));
}

/**
 * Puts a delivery into stock. A buying price that differs from the product's cost
 * becomes the new cost (so profit uses the newest price), and the change is logged.
 */
export async function receiveStockTx(
  tx: Tx,
  opts: { shopId: number; ownerId: number; lines: ReceiveLine[]; byName: string; note?: string | null; orderId?: number | null },
) {
  const ids = [...new Set(opts.lines.map((l) => l.productId))];
  const products = await tx
    .select({ id: schema.products.id, costCents: schema.products.costCents })
    .from(schema.products)
    .where(and(eq(schema.products.ownerId, opts.ownerId), inArray(schema.products.id, ids)));
  const cost = new Map(products.map((p) => [p.id, p.costCents]));
  for (const l of opts.lines) {
    if (!cost.has(l.productId)) throw new SaleError("A product on this list was not found");
    const change = roundQty(l.quantity);
    await tx
      .insert(schema.stock)
      .values({ shopId: opts.shopId, productId: l.productId, quantity: change })
      .onDuplicateKeyUpdate({ set: { quantity: sql`${schema.stock.quantity} + ${change}` } });
    const unitCost = l.unitCostCents ?? cost.get(l.productId)!;
    await tx.insert(schema.stockMovements).values({
      shopId: opts.shopId,
      productId: l.productId,
      change,
      reason: "receive",
      unitCostCents: unitCost,
      purchaseOrderId: opts.orderId ?? null,
      note: opts.note ?? null,
      byName: opts.byName,
    });
    const old = cost.get(l.productId)!;
    if (l.unitCostCents !== null && l.unitCostCents !== undefined && l.unitCostCents !== old) {
      await tx.update(schema.products).set({ costCents: l.unitCostCents }).where(eq(schema.products.id, l.productId));
      await tx.insert(schema.productChanges).values({
        ownerId: opts.ownerId,
        productId: l.productId,
        field: "cost",
        oldValue: String(old),
        newValue: String(l.unitCostCents),
        byName: opts.byName,
      });
      cost.set(l.productId, l.unitCostCents);
    }
  }
}

export async function receiveStock(opts: Parameters<typeof receiveStockTx>[1]) {
  return db.transaction((tx) => receiveStockTx(tx, opts));
}

/** Saves a purchase order (new or a draft), and receives it into stock when `receive` is true. */
export async function savePurchaseOrder(opts: {
  shopId: number;
  ownerId: number;
  id?: number | null;
  supplier?: string | null;
  reference?: string | null;
  note?: string | null;
  lines: ReceiveLine[];
  receive: boolean;
  byName: string;
}) {
  const lines = cleanLines(opts.lines);
  // Orders need a price on each line so the total means something; use the product's cost when blank.
  return db.transaction(async (tx) => {
    const ids = [...new Set(lines.map((l) => l.productId))];
    const products = await tx
      .select({ id: schema.products.id, costCents: schema.products.costCents })
      .from(schema.products)
      .where(and(eq(schema.products.ownerId, opts.ownerId), inArray(schema.products.id, ids)));
    const cost = new Map(products.map((p) => [p.id, p.costCents]));
    if (ids.some((id) => !cost.has(id))) throw new SaleError("A product on this list was not found");
    const priced = lines.map((l) => ({ ...l, unitCostCents: l.unitCostCents ?? cost.get(l.productId)! }));
    const totalCents = priced.reduce((s, l) => s + lineTotalCents(l), 0);
    const header = {
      supplier: opts.supplier?.trim().slice(0, 160) || null,
      reference: opts.reference?.trim().slice(0, 80) || null,
      note: opts.note?.trim().slice(0, 255) || null,
      totalCents,
    };

    let orderId = opts.id ?? null;
    if (orderId) {
      const [o] = await tx
        .select()
        .from(schema.purchaseOrders)
        .where(and(eq(schema.purchaseOrders.id, orderId), eq(schema.purchaseOrders.shopId, opts.shopId)))
        .for("update");
      if (!o) throw new SaleError("Purchase order not found");
      if (o.status === "received") throw new SaleError("This order was already received");
      await tx.update(schema.purchaseOrders).set(header).where(eq(schema.purchaseOrders.id, orderId));
      await tx.delete(schema.purchaseOrderLines).where(eq(schema.purchaseOrderLines.orderId, orderId));
    } else {
      const [r] = await tx.insert(schema.purchaseOrders).values({ shopId: opts.shopId, createdBy: opts.byName, ...header });
      orderId = r.insertId;
    }
    await tx.insert(schema.purchaseOrderLines).values(
      priced.map((l) => ({ orderId: orderId!, productId: l.productId, quantity: l.quantity, unitCostCents: l.unitCostCents, lineTotalCents: lineTotalCents(l) })),
    );
    if (opts.receive) {
      const note = ["Purchase order", header.supplier, header.reference].filter(Boolean).join(" · ");
      await receiveStockTx(tx, { shopId: opts.shopId, ownerId: opts.ownerId, lines: priced, byName: opts.byName, note, orderId });
      await tx
        .update(schema.purchaseOrders)
        .set({ status: "received", receivedBy: opts.byName, receivedAt: new Date() })
        .where(eq(schema.purchaseOrders.id, orderId));
    }
    return { id: orderId, totalCents };
  });
}

export async function getPurchaseOrder(shopId: number, id: number) {
  const [order] = await db
    .select()
    .from(schema.purchaseOrders)
    .where(and(eq(schema.purchaseOrders.id, id), eq(schema.purchaseOrders.shopId, shopId)));
  if (!order) return null;
  const lines = await db
    .select({
      productId: schema.purchaseOrderLines.productId,
      name: schema.products.name,
      quantity: schema.purchaseOrderLines.quantity,
      unitCostCents: schema.purchaseOrderLines.unitCostCents,
      lineTotalCents: schema.purchaseOrderLines.lineTotalCents,
    })
    .from(schema.purchaseOrderLines)
    .innerJoin(schema.products, eq(schema.products.id, schema.purchaseOrderLines.productId))
    .where(eq(schema.purchaseOrderLines.orderId, id))
    .orderBy(schema.purchaseOrderLines.id);
  return { order, lines };
}

export async function deleteDraftOrder(shopId: number, id: number) {
  await db.transaction(async (tx) => {
    const [o] = await tx
      .select()
      .from(schema.purchaseOrders)
      .where(and(eq(schema.purchaseOrders.id, id), eq(schema.purchaseOrders.shopId, shopId)));
    if (!o || o.status !== "draft") throw new SaleError("Only orders not yet received can be deleted");
    await tx.delete(schema.purchaseOrderLines).where(eq(schema.purchaseOrderLines.orderId, id));
    await tx.delete(schema.purchaseOrders).where(eq(schema.purchaseOrders.id, id));
  });
}

/** Logs edits to a product (name, prices, barcode, on/off) for the products report. */
export async function logProductChanges(
  ownerId: number,
  productId: number,
  before: { name: string; priceCents: number; costCents: number; barcode: string | null; active: boolean },
  after: { name: string; priceCents: number; costCents: number; barcode: string | null; active: boolean },
  byName: string,
) {
  const rows: (typeof schema.productChanges.$inferInsert)[] = [];
  const add = (field: "name" | "price" | "cost" | "barcode" | "active", o: unknown, n: unknown) => {
    if (String(o ?? "") !== String(n ?? "")) {
      rows.push({ ownerId, productId, field, oldValue: o === null ? null : String(o).slice(0, 190), newValue: n === null ? null : String(n).slice(0, 190), byName });
    }
  };
  add("name", before.name, after.name);
  add("price", before.priceCents, after.priceCents);
  add("cost", before.costCents, after.costCents);
  add("barcode", before.barcode, after.barcode);
  add("active", before.active ? "on" : "off", after.active ? "on" : "off");
  if (rows.length) await db.insert(schema.productChanges).values(rows);
}
