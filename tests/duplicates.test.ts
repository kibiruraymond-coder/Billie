// Products imported twice: merging them back into one, and import matching.
import { beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { eq, inArray } from "drizzle-orm";
import { matchImportRow } from "@/lib/product-match";

describe("matching imported lines to products Billie already has", () => {
  const existing = [
    { id: 1, name: "1PC", barcode: null, priceCents: 5500 },
    { id: 2, name: "1PC", barcode: null, priceCents: 5000 },
    { id: 3, name: "Sugar 1kg", barcode: "616", priceCents: 18000 },
  ];
  it("matches by barcode, then name at the same price, and never twice", () => {
    const used = new Set<number>();
    expect(matchImportRow(existing, { name: "Anything", barcode: "616", priceCents: 1 }, used)?.id).toBe(3);
    expect(matchImportRow(existing, { name: " 1pc ", priceCents: 5000 }, used)?.id).toBe(2);
    used.add(2);
    expect(matchImportRow(existing, { name: "1PC", priceCents: 5000 }, used)?.id).toBe(1);
    used.add(1);
    expect(matchImportRow(existing, { name: "1PC", priceCents: 5000 }, used)).toBeUndefined();
    expect(matchImportRow(existing, { name: "Bread", priceCents: 6000 }, new Set())).toBeUndefined();
  });
  it("updates the price of a product with a new price", () => {
    expect(matchImportRow(existing.slice(2), { name: "sugar 1KG", priceCents: 19000 }, new Set())?.id).toBe(3);
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("merging duplicate products", () => {
  let db: typeof import("@/db").db;
  let schema: typeof import("@/db").schema;
  let sales: typeof import("@/lib/sales");
  let products: typeof import("@/lib/products");
  let ownerId: number, shopId: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ||= "test-secret-test-secret-test-secret!";
    execSync("node scripts/migrate.mjs", { env: { ...process.env, DATABASE_URL: url } });
    ({ db, schema } = await import("@/db"));
    sales = await import("@/lib/sales");
    products = await import("@/lib/products");
    const [o] = await db.insert(schema.owners).values({ name: "O", businessName: "T", email: `dup${Date.now()}@example.com`, passwordHash: "x" });
    ownerId = o.insertId;
    const [s] = await db.insert(schema.shops).values({ ownerId, name: "Dup shop" });
    shopId = s.insertId;
  });

  async function imported(name: string, priceCents: number, qty: number) {
    const [p] = await db.insert(schema.products).values({ ownerId, name, priceCents });
    await db.insert(schema.stock).values({ shopId, productId: p.insertId, quantity: 0 });
    if (qty) await sales.changeStock({ shopId, productId: p.insertId, change: qty, reason: "receive", note: "Import", byName: "O" });
    return p.insertId;
  }

  it("joins copies, keeps sales, and counts the imported stock once", async () => {
    const milkA = await imported("MILK MT KENYA 40", 4000, 40);
    const milkB = await imported("MILK MT KENYA 40", 4000, 40);
    const pcA = await imported("1PC", 5500, 0);
    const pcB = await imported("1PC", 5500, 0);
    const pc50 = await imported("1PC", 5000, 0);
    const soap = await imported("Soap", 2000, 3);
    const seller = { ownerId, shopId, staffId: null, name: "O", role: "owner" as const, shiftId: null };
    await sales.createSale(seller, { lines: [{ productId: milkA, quantity: 2 }], payment: { method: "cash", tenderedCents: 8000 } });
    const sold = await sales.createSale(seller, { lines: [{ productId: milkB, quantity: 1 }], payment: { method: "cash", tenderedCents: 4000 } });
    await sales.changeStock({ shopId, productId: milkB, change: 5, reason: "receive", note: "Delivery", byName: "O" });

    expect(await products.findDuplicates(ownerId)).toEqual([[milkA, milkB], [pcA, pcB]]);
    expect(await products.mergeDuplicates(ownerId)).toEqual({ products: 2, removed: 2 });
    expect(await products.findDuplicates(ownerId)).toEqual([]);

    const left = await db.select({ id: schema.products.id }).from(schema.products).where(eq(schema.products.ownerId, ownerId));
    expect(left.map((p) => p.id).sort((a, b) => a - b)).toEqual([milkA, pcA, pc50, soap]);

    // 40 imported once, 3 sold across both copies, 5 delivered to the second copy.
    const [st] = await db.select().from(schema.stock).where(eq(schema.stock.productId, milkA));
    expect(Number(st.quantity)).toBe(42);
    const [item] = await db.select().from(schema.saleItems).where(eq(schema.saleItems.saleId, sold.saleId));
    expect(item.productId).toBe(milkA);
    expect(await db.select().from(schema.stock).where(inArray(schema.stock.productId, [milkB, pcB]))).toEqual([]);
    const moves = await db.select().from(schema.stockMovements).where(eq(schema.stockMovements.productId, milkA));
    expect(moves.reduce((n, m) => n + Number(m.change), 0)).toBe(42);
  });
});
