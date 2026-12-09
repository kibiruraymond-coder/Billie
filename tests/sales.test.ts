// Runs against a real MySQL database named in TEST_DATABASE_URL.
import { beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { eq } from "drizzle-orm";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("cash sales", () => {
  let mod: typeof import("@/lib/sales");
  let db: typeof import("@/db").db;
  let schema: typeof import("@/db").schema;
  let ownerId: number, shopId: number, sugarId: number, milkId: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    execSync("node scripts/migrate.mjs", { env: { ...process.env, DATABASE_URL: url } });
    ({ db, schema } = await import("@/db"));
    mod = await import("@/lib/sales");
    const [o] = await db.insert(schema.owners).values({
      name: "Test Owner", businessName: "Test", email: `t${Date.now()}@example.com`, passwordHash: "x",
    });
    ownerId = o.insertId;
    const [s] = await db.insert(schema.shops).values({ ownerId, name: "Test shop" });
    shopId = s.insertId;
    const [p1] = await db.insert(schema.products).values({ ownerId, name: "Sugar 1kg", priceCents: 18000, costCents: 16000 });
    sugarId = p1.insertId;
    const [p2] = await db.insert(schema.products).values({ ownerId, name: "Milk 500ml", priceCents: 6500, costCents: 5500 });
    milkId = p2.insertId;
    await mod.changeStock({ shopId, productId: sugarId, change: 10, reason: "receive", byName: "Test" });
  });

  const seller = () => ({ ownerId, shopId, staffId: null, name: "Test Owner", role: "owner" as const });

  it("records the sale, uses database prices and lowers stock", async () => {
    const r = await mod.createCashSale(seller(), {
      lines: [{ productId: sugarId, quantity: 2 }, { productId: milkId, quantity: 1 }],
      cashTenderedCents: 50000,
    });
    expect(r.totalCents).toBe(42500);
    expect(r.changeCents).toBe(7500);
    expect(r.receiptNo).toBe(1);

    const [st] = await db.select().from(schema.stock).where(eq(schema.stock.productId, sugarId));
    expect(st.quantity).toBe(8);
    const [milk] = await db.select().from(schema.stock).where(eq(schema.stock.productId, milkId));
    expect(milk.quantity).toBe(-1); // sold before any stock was recorded
  });

  it("numbers receipts in order per shop", async () => {
    const r = await mod.createCashSale(seller(), { lines: [{ productId: milkId, quantity: 1 }], cashTenderedCents: 6500 });
    expect(r.receiptNo).toBe(2);
  });

  it("refuses too little cash and another owner's products", async () => {
    await expect(
      mod.createCashSale(seller(), { lines: [{ productId: sugarId, quantity: 1 }], cashTenderedCents: 100 }),
    ).rejects.toThrow(/less than the total/);
    await expect(
      mod.createCashSale({ ...seller(), ownerId: ownerId + 9999 }, { lines: [{ productId: sugarId, quantity: 1 }], cashTenderedCents: 99999 }),
    ).rejects.toThrow(/no longer available/);
  });
});
