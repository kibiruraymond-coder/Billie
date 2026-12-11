// Runs against a real MySQL database named in TEST_DATABASE_URL.
import { beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("till shifts and end-of-day reports", () => {
  let sales: typeof import("@/lib/sales");
  let shifts: typeof import("@/lib/shifts");
  let db: typeof import("@/db").db;
  let schema: typeof import("@/db").schema;
  let ownerId: number, shopId: number, breadId: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    execSync("node scripts/migrate.mjs", { env: { ...process.env, DATABASE_URL: url } });
    ({ db, schema } = await import("@/db"));
    sales = await import("@/lib/sales");
    shifts = await import("@/lib/shifts");
    const [o] = await db.insert(schema.owners).values({ name: "Owner", businessName: "T", email: `s${Date.now()}@example.com`, passwordHash: "x" });
    ownerId = o.insertId;
    const [s] = await db.insert(schema.shops).values({ ownerId, name: "Shift shop" });
    shopId = s.insertId;
    const [p] = await db.insert(schema.products).values({ ownerId, name: "Bread", priceCents: 6000 });
    breadId = p.insertId;
  });

  it("tags sales to the shift and balances the cash drawer", async () => {
    const shift = await shifts.openShift({ shopId, staffId: 42, sellerName: "Wanjiru", openingFloatCents: 100000 });
    expect(await shifts.openShift({ shopId, staffId: 42, sellerName: "Wanjiru", openingFloatCents: 5 })).toMatchObject({ id: shift.id });
    expect((await shifts.getOpenShift({ shopId, staffId: 42 }))?.id).toBe(shift.id);
    expect(await shifts.getOpenShift({ shopId, staffId: 43 })).toBeNull();

    const seller = { ownerId, shopId, staffId: 42, name: "Wanjiru", role: "cashier" as const, shiftId: shift.id };
    await sales.createSale(seller, { lines: [{ productId: breadId, quantity: 2 }], payment: { method: "cash", tenderedCents: 20000 } });
    await sales.createSale(seller, { lines: [{ productId: breadId, quantity: 1 }], payment: { method: "mpesa", reference: "TLK2AB3CDE", manual: true } });
    const voided = await sales.createSale(seller, { lines: [{ productId: breadId, quantity: 1 }], payment: { method: "cash", tenderedCents: 6000 } });
    await sales.voidSale(shopId, voided.saleId, "Manager", "Wrong item");
    // Someone else's sale must not count.
    await sales.createSale({ ...seller, staffId: null, shiftId: null }, { lines: [{ productId: breadId, quantity: 5 }], payment: { method: "cash", tenderedCents: 30000 } });

    const x = await shifts.shiftReport(shift.id);
    expect(x).toMatchObject({ salesCount: 2, totalCents: 18000, cashCents: 12000, mpesaCodeCents: 6000, voidCount: 1, voidCents: 6000, expectedCashCents: 112000, differenceCents: null });

    const z = await shifts.closeShift({ shiftId: shift.id, shopId, countedCashCents: 111500, closedBy: "Wanjiru" });
    expect(z?.differenceCents).toBe(-500);
    expect(z?.shift.closedAt).not.toBeNull();
    await expect(shifts.closeShift({ shiftId: shift.id, shopId, countedCashCents: 0, closedBy: "x" })).rejects.toThrow(/already closed/);
    await expect(shifts.closeShift({ shiftId: shift.id, shopId: shopId + 999, countedCashCents: 0, closedBy: "x" })).rejects.toThrow(/not found/);
    expect(await shifts.getOpenShift({ shopId, staffId: 42 })).toBeNull();

    const day = await shifts.shiftsBetween(shopId, new Date(Date.now() - 3600_000), new Date(Date.now() + 3600_000));
    expect(day.map((d) => d.shift.id)).toEqual([shift.id]);
  });

  it("keeps the owner's shift separate and refuses a negative float", async () => {
    await expect(shifts.openShift({ shopId, staffId: null, sellerName: "Owner", openingFloatCents: -1 })).rejects.toThrow();
    const s = await shifts.openShift({ shopId, staffId: null, sellerName: "Owner", openingFloatCents: 0 });
    expect((await shifts.getOpenShift({ shopId, staffId: null }))?.id).toBe(s.id);
    expect((await shifts.openShifts(shopId)).map((r) => r.shift.id)).toEqual([s.id]);
    const closed = await shifts.closeShift({ shiftId: s.id, shopId, countedCashCents: null, closedBy: "Owner" });
    expect(closed?.differenceCents).toBeNull();
  });
});
