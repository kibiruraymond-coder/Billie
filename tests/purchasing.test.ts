// Receiving stock with buying prices, purchase orders, products report, date ranges, payer labels.
import { beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { and, eq } from "drizzle-orm";
import { readRange, rangeQuery } from "@/lib/date-range";
import { payerLabel, shortPhone } from "@/lib/payer";

describe("date ranges", () => {
  it("reads From and To days in Nairobi time, both included", () => {
    const r = readRange({ from: "2026-12-17", to: "2026-12-29" });
    expect(r.from.toISOString()).toBe("2026-12-16T21:00:00.000Z");
    expect(r.to.toISOString()).toBe("2026-12-29T21:00:00.000Z");
    expect(r.label).toMatch(/17 Dec 2026 to 29 Dec 2026/);
    expect(rangeQuery(r)).toBe("from=2026-12-17&to=2026-12-29");
    // swapped dates are put the right way round
    expect(readRange({ from: "2026-12-29", to: "2026-12-17" }).fromStr).toBe("2026-12-17");
    expect(readRange({ range: "week" }, "today", new Date("2026-12-28T12:00:00Z")).fromStr).toBe("2026-12-22");
    expect(readRange({}, "today", new Date("2026-12-28T22:00:00Z")).fromStr).toBe("2026-12-29");
  });
});

describe("payer labels", () => {
  it("uses the name, else a partly hidden number", () => {
    expect(payerLabel("JOHN KAMAU", "254712345678")).toBe("JOHN KAMAU");
    expect(payerLabel(null, "254712345678")).toBe("0712 *** 678");
    expect(payerLabel("", "2547 ***** 126")).toBe("07 ***** 126");
    expect(shortPhone("a3f9c2e1d0b8a7f6e5d4c3b2a1f0e9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a3f2")).toBeNull();
    expect(payerLabel(null, null)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("receiving stock", () => {
  let pu: typeof import("@/lib/purchasing");
  let rep: typeof import("@/lib/product-report");
  let db: typeof import("@/db").db;
  let schema: typeof import("@/db").schema;
  let ownerId: number, shopId: number, eggs: number, milk: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ||= "test-secret-test-secret-test-secret!";
    execSync("node scripts/migrate.mjs", { env: { ...process.env, DATABASE_URL: url } });
    ({ db, schema } = await import("@/db"));
    pu = await import("@/lib/purchasing");
    rep = await import("@/lib/product-report");
    const [o] = await db.insert(schema.owners).values({ name: "O", businessName: "P", email: `p${Date.now()}@example.com`, passwordHash: "x" });
    ownerId = o.insertId;
    const [s] = await db.insert(schema.shops).values({ ownerId, name: "PO shop" });
    shopId = s.insertId;
    const [e] = await db.insert(schema.products).values({ ownerId, name: "Eggs tray", priceCents: 45000, costCents: 38000 });
    eggs = e.insertId;
    const [m] = await db.insert(schema.products).values({ ownerId, name: "Milk 500ml", priceCents: 6000, costCents: 5000 });
    milk = m.insertId;
  });

  const stockOf = async (productId: number) => {
    const [r] = await db.select().from(schema.stock).where(and(eq(schema.stock.shopId, shopId), eq(schema.stock.productId, productId)));
    return Number(r?.quantity ?? 0);
  };
  const costOf = async (productId: number) => (await db.select().from(schema.products).where(eq(schema.products.id, productId)))[0].costCents;

  it("a new buying price becomes the product's cost and is logged", async () => {
    await pu.receiveStock({ shopId, ownerId, lines: [{ productId: eggs, quantity: 10, unitCostCents: 40000 }], byName: "Kibiru" });
    expect(await stockOf(eggs)).toBe(10);
    expect(await costOf(eggs)).toBe(40000);
    // same price again: no new change logged
    await pu.receiveStock({ shopId, ownerId, lines: [{ productId: eggs, quantity: 5, unitCostCents: 40000 }], byName: "Kibiru" });
    // blank price keeps the old cost
    await pu.receiveStock({ shopId, ownerId, lines: [{ productId: eggs, quantity: 1, unitCostCents: null }], byName: "Kibiru" });
    expect(await costOf(eggs)).toBe(40000);
    const changes = await db.select().from(schema.productChanges).where(eq(schema.productChanges.productId, eggs));
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ field: "cost", oldValue: "38000", newValue: "40000" });
  });

  it("saves a purchase order, then receives every line at once", async () => {
    const draft = await pu.savePurchaseOrder({
      shopId, ownerId, supplier: "Kenchic", reference: "INV-9", byName: "Kibiru", receive: false,
      lines: [{ productId: eggs, quantity: 20, unitCostCents: 39000 }, { productId: milk, quantity: 24 }],
    });
    expect(draft.totalCents).toBe(20 * 39000 + 24 * 5000);
    expect(await stockOf(milk)).toBe(0);
    await expect(pu.savePurchaseOrder({ shopId, ownerId, id: draft.id, byName: "K", receive: true, lines: [{ productId: milk, quantity: 0 }] })).rejects.toThrow(/quantity/);
    await pu.savePurchaseOrder({
      shopId, ownerId, id: draft.id, supplier: "Kenchic", byName: "Kibiru", receive: true,
      lines: [{ productId: eggs, quantity: 20, unitCostCents: 39000 }, { productId: milk, quantity: 24, unitCostCents: 5200 }],
    });
    expect(await stockOf(eggs)).toBe(36);
    expect(await stockOf(milk)).toBe(24);
    expect(await costOf(milk)).toBe(5200);
    const o = await pu.getPurchaseOrder(shopId, draft.id);
    expect(o?.order.status).toBe("received");
    await expect(pu.savePurchaseOrder({ shopId, ownerId, id: draft.id, byName: "K", receive: true, lines: [{ productId: milk, quantity: 1 }] })).rejects.toThrow(/already received/);
    await expect(pu.deleteDraftOrder(shopId, draft.id)).rejects.toThrow();
  });

  it("the products report shows sales per day and every delivery", async () => {
    const { createSale } = await import("@/lib/sales");
    const { openShift } = await import("@/lib/shifts");
    const shift = await openShift({ shopId, staffId: null, sellerName: "Kibiru", openingFloatCents: 0 });
    const seller = { ownerId, shopId, staffId: null, name: "Kibiru", role: "owner" as const, shiftId: shift.id };
    await createSale(seller, { lines: [{ productId: eggs, quantity: 3 }], payment: { method: "cash", tenderedCents: 200000 } });
    const from = new Date(Date.now() - 86400_000), to = new Date(Date.now() + 86400_000);
    const all = await rep.productsSummary(shopId, ownerId, from, to);
    const e = all.find((r) => r.id === eggs)!;
    expect(e).toMatchObject({ qtySold: 3, salesCents: 135000, qtyReceived: 36, stock: 33 });
    expect(e.profitCents).toBe(135000 - 3 * 39000);
    const d = await rep.productDetail(shopId, ownerId, eggs, from, to, "day");
    expect(d!.rows).toHaveLength(1);
    expect(d!.rows[0]).toMatchObject({ qty: 3, receipts: 1 });
    expect(d!.timeline.filter((t) => t.kind === "receive")).toHaveLength(4);
    expect(d!.timeline.some((t) => t.kind === "cost")).toBe(true);
  });
});
