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

  it("voids a sale and puts the stock back", async () => {
    const r = await mod.createCashSale(seller(), { lines: [{ productId: sugarId, quantity: 3 }], cashTenderedCents: 54000 });
    const before = await db.select().from(schema.stock).where(eq(schema.stock.productId, sugarId));
    await mod.voidSale(shopId, r.saleId, "Manager", "Returned");
    const after = await db.select().from(schema.stock).where(eq(schema.stock.productId, sugarId));
    expect(after[0].quantity).toBe(before[0].quantity + 3);
    await expect(mod.voidSale(shopId, r.saleId, "Manager", "Again")).rejects.toThrow(/already voided/);
  });

  it("saves an offline sale only once, at the price the till showed", async () => {
    const input = {
      lines: [{ productId: milkId, quantity: 2 }],
      clientId: "offline-abc",
      priceOverrides: new Map([[milkId, 6000]]),
      payment: { method: "cash" as const, tenderedCents: 12000 },
    };
    const a = await mod.createSale(seller(), input);
    const b = await mod.createSale(seller(), input);
    expect(b.saleId).toBe(a.saleId);
    expect(a.totalCents).toBe(12000);
  });

  it("saves an M-Pesa sale once when the payment is confirmed", async () => {
    const mp = await import("@/lib/mpesa-payments");
    const { items } = await mod.priceCart(ownerId, [{ productId: sugarId, quantity: 1 }]);
    await db.insert(schema.mpesaRequests).values({
      shopId,
      checkoutRequestId: "ws_CO_test1",
      phone: "254712345678",
      amountCents: 18000,
      cartJson: JSON.stringify(items),
      sellerJson: JSON.stringify(seller()),
    });
    const first = await mp.settleMpesa("ws_CO_test1", { resultCode: 0, receiptNumber: "TLK2AB3CDE", amount: 180 });
    const again = await mp.settleMpesa("ws_CO_test1", { resultCode: 0, receiptNumber: "TLK2AB3CDE", amount: 180 });
    expect(first?.status).toBe("paid");
    expect(again?.saleId).toBe(first?.saleId);
    const pays = await db.select().from(schema.payments).where(eq(schema.payments.saleId, first!.saleId!));
    expect(pays[0]).toMatchObject({ method: "mpesa", reference: "TLK2AB3CDE" });
  });

  it("does not save a sale when the customer cancels or underpays", async () => {
    const mp = await import("@/lib/mpesa-payments");
    for (const [id, res] of [
      ["ws_CO_cancel", { resultCode: 1032, resultDesc: "Request cancelled by user" }],
      ["ws_CO_short", { resultCode: 0, amount: 1, receiptNumber: "X" }],
    ] as const) {
      await db.insert(schema.mpesaRequests).values({
        shopId, checkoutRequestId: id, phone: "254712345678", amountCents: 18000, cartJson: "[]", sellerJson: JSON.stringify(seller()),
      });
      const r = await mp.settleMpesa(id, res);
      expect(r?.status).toBe("failed");
      expect(r?.saleId ?? null).toBeNull();
    }
  });
});
