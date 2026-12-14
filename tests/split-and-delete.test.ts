// Split payments (part cash, part M-Pesa) and deleting products.
import { beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { eq } from "drizzle-orm";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("split payments and deleting products", () => {
  const run = Date.now().toString(36).toUpperCase();
  let db: typeof import("@/db").db;
  let schema: typeof import("@/db").schema;
  let sales: typeof import("@/lib/sales");
  let shifts: typeof import("@/lib/shifts");
  let tp: typeof import("@/lib/till-payments");
  let mp: typeof import("@/lib/mpesa-payments");
  let products: typeof import("@/lib/products");
  let ownerId: number, shopId: number, soapId: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ||= "test-secret-test-secret-test-secret!";
    execSync("node scripts/migrate.mjs", { env: { ...process.env, DATABASE_URL: url } });
    ({ db, schema } = await import("@/db"));
    sales = await import("@/lib/sales");
    shifts = await import("@/lib/shifts");
    tp = await import("@/lib/till-payments");
    mp = await import("@/lib/mpesa-payments");
    products = await import("@/lib/products");
    const [o] = await db.insert(schema.owners).values({ name: "O", businessName: "T", email: `sp${Date.now()}@example.com`, passwordHash: "x" });
    ownerId = o.insertId;
    const [s] = await db.insert(schema.shops).values({ ownerId, name: "Split shop" });
    shopId = s.insertId;
    const [p] = await db.insert(schema.products).values({ ownerId, name: "Soap", priceCents: 20000, barcode: `SOAP${run}` });
    soapId = p.insertId;
  });

  it("works out what M-Pesa still has to pay", () => {
    expect(sales.mpesaDueCents(20000, 10000)).toBe(10000);
    expect(sales.mpesaDueCents(20050, 10000)).toBe(10100); // M-Pesa takes whole shillings
    expect(sales.mpesaDueCents(20000)).toBe(20000);
    expect(() => sales.mpesaDueCents(20000, 20000)).toThrow(/whole total/);
    expect(() => sales.mpesaDueCents(20000, -1)).toThrow();
  });

  it("records cash + M-Pesa code on one receipt and counts both on the Z report", async () => {
    const shift = await shifts.openShift({ shopId, staffId: 5, sellerName: "Akinyi", openingFloatCents: 50000 });
    const seller = { ownerId, shopId, staffId: 5, name: "Akinyi", role: "cashier" as const, shiftId: shift.id };
    const r = await sales.createSale(seller, {
      lines: [{ productId: soapId, quantity: 1 }],
      payment: { method: "mpesa", reference: `S${run}`.slice(0, 10), manual: true, cashCents: 10000 },
    });
    expect(r).toMatchObject({ totalCents: 20000, changeCents: 0 });
    const pays = await db.select().from(schema.payments).where(eq(schema.payments.saleId, r.saleId));
    expect(pays.map((p) => [p.method, p.amountCents]).sort()).toEqual([["cash", 10000], ["mpesa", 10000]]);

    const z = await shifts.shiftReport(shift.id);
    expect(z).toMatchObject({ salesCount: 1, totalCents: 20000, cashCents: 10000, mpesaCodeCents: 10000, expectedCashCents: 60000 });

    await expect(
      sales.createSale(seller, { lines: [{ productId: soapId, quantity: 1 }], payment: { method: "mpesa", reference: "X", manual: true, cashCents: 25000 } }),
    ).rejects.toThrow(/whole total/);
  });

  it("uses a till payment for the part not paid in cash", async () => {
    await tp.recordTillPayment(shopId, { TransID: `T${run}`, TransAmount: "100", FirstName: "JANE" });
    const [pay] = (await tp.unclaimedTillPayments(shopId)).filter((p) => p.transId === `T${run}`);
    const seller = { ownerId, shopId, staffId: null, name: "O", role: "owner" as const, shiftId: null };
    await expect(tp.saleFromTillPayment(seller, [{ productId: soapId, quantity: 1 }], pay.id, 5000)).rejects.toThrow(/left to pay/);
    const sale = await tp.saleFromTillPayment(seller, [{ productId: soapId, quantity: 1 }], pay.id, 10000);
    const pays = await db.select().from(schema.payments).where(eq(schema.payments.saleId, sale.saleId));
    expect(pays.map((p) => [p.method, p.amountCents, p.payerName]).sort()).toEqual([["cash", 10000, null], ["mpesa", 10000, "JANE"]]);
  });

  it("saves an M-Pesa prompt sale with the cash part once Safaricom confirms", async () => {
    const seller = { ownerId, shopId, staffId: null, name: "O", role: "owner" as const, shiftId: null };
    const { items } = await sales.priceCart(ownerId, [{ productId: soapId, quantity: 1 }]);
    await db.insert(schema.mpesaRequests).values({
      shopId, checkoutRequestId: `ws_${run}`, phone: "254712345678", amountCents: 5000, cashCents: 15000,
      cartJson: JSON.stringify(items), sellerJson: JSON.stringify(seller),
    });
    const settled = await mp.settleMpesa(`ws_${run}`, { resultCode: 0, receiptNumber: `P${run}`.slice(0, 10), amount: 50 });
    expect(settled?.status).toBe("paid");
    const pays = await db.select().from(schema.payments).where(eq(schema.payments.saleId, settled!.saleId!));
    expect(pays.map((p) => [p.method, p.amountCents]).sort()).toEqual([["cash", 15000], ["mpesa", 5000]]);
  });

  it("deletes unsold products for good and hides sold ones, freeing the barcode", async () => {
    const [n] = await db.insert(schema.products).values({ ownerId, name: "Never sold", priceCents: 100 });
    await sales.changeStock({ shopId, productId: n.insertId, change: 3, reason: "receive", byName: "O" });
    const [other] = await db.insert(schema.owners).values({ name: "X", businessName: "X", email: `x${Date.now()}@example.com`, passwordHash: "x" });

    // Someone else's account can't delete this shop's products.
    expect(await products.deleteProducts(other.insertId, [soapId, n.insertId])).toEqual({ removed: 0, archived: 0 });

    expect(await products.deleteProducts(ownerId, [soapId, n.insertId])).toEqual({ removed: 1, archived: 1 });
    expect(await db.select().from(schema.products).where(eq(schema.products.id, n.insertId))).toHaveLength(0);
    expect(await db.select().from(schema.stock).where(eq(schema.stock.productId, n.insertId))).toHaveLength(0);
    const [soap] = await db.select().from(schema.products).where(eq(schema.products.id, soapId));
    expect(soap).toMatchObject({ active: false, barcode: null });
    expect(soap.deletedAt).not.toBeNull();
    // Old sales still have their lines.
    expect((await db.select().from(schema.saleItems).where(eq(schema.saleItems.productId, soapId))).length).toBeGreaterThan(0);
    // The till can't sell it any more.
    await expect(sales.priceCart(ownerId, [{ productId: soapId, quantity: 1 }])).rejects.toThrow(/no longer sold/);
    // The barcode can go on a new product.
    await db.insert(schema.products).values({ ownerId, name: "New soap", priceCents: 21000, barcode: `SOAP${run}` });
  });
});
