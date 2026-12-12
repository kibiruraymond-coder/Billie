// What owners pay Billie, and locking unpaid accounts.
import { beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { eq } from "drizzle-orm";
import { access, addMonths, applyPayment, canChoosePlan, quote, type Account } from "@/lib/billing";

const d = (s: string) => new Date(s);
const base = (over: Partial<Account> = {}): Account => ({
  plan: "monthly",
  paidUntil: d("2027-01-10T00:00:00Z"),
  createdAt: d("2026-12-01T00:00:00Z"),
  trialMonthsPaid: 0,
  buyCreditCents: 0,
  ...over,
});

describe("billing rules", () => {
  it("adds calendar months", () => {
    expect(addMonths(d("2027-01-31T10:00:00Z"), 1).toISOString()).toBe("2027-02-28T10:00:00.000Z");
    expect(addMonths(d("2027-11-15T00:00:00Z"), 3).toISOString()).toBe("2028-02-15T00:00:00.000Z");
  });

  it("prices monthly at 1,500 and try-before-buying at 1,000 for 3 months, then 1,500", () => {
    expect(quote(base(), { kind: "months", count: 1 }).amountCents).toBe(150_000);
    const t = base({ plan: "try_to_buy" });
    expect(quote(t, { kind: "months", count: 1 }).amountCents).toBe(100_000);
    // 3 cheap months + 2 normal months
    expect(quote(t, { kind: "months", count: 5 }).amountCents).toBe(3 * 100_000 + 2 * 150_000);
    expect(quote({ ...t, trialMonthsPaid: 3 }, { kind: "months", count: 1 }).amountCents).toBe(150_000);
    expect(() => quote(base({ plan: "none" }), { kind: "months", count: 1 })).toThrow(/Choose/);
  });

  it("takes try-before-buying payments off the 30,000 price", () => {
    let a = base({ plan: "try_to_buy" });
    const now = d("2027-01-05T00:00:00Z");
    a = applyPayment(a, { kind: "months", count: 1 }, now);
    a = applyPayment(a, { kind: "months", count: 1 }, now);
    expect(a).toMatchObject({ trialMonthsPaid: 2, buyCreditCents: 200_000 });
    expect(a.paidUntil!.toISOString()).toBe("2027-03-10T00:00:00.000Z");
    // Third month cheap, fourth at normal price and not counted toward buying.
    a = applyPayment(a, { kind: "months", count: 2 }, now);
    expect(a).toMatchObject({ trialMonthsPaid: 3, buyCreditCents: 300_000 });
    expect(quote(a, { kind: "buy" }).amountCents).toBe(2_700_000);
    const bought = applyPayment(a, { kind: "buy" }, now);
    expect(bought).toMatchObject({ plan: "owned", buyCreditCents: 0 });
    // Paid time left (to 10 May) carries over, plus a year.
    expect(bought.paidUntil!.toISOString()).toBe("2028-05-10T00:00:00.000Z");
    expect(quote(bought, { kind: "year", count: 1 }).amountCents).toBe(400_000);
    expect(() => quote(bought, { kind: "buy" })).toThrow(/already bought/);
    expect(canChoosePlan(bought, "monthly")).toMatch(/already bought/);
  });

  it("buys outright straight away for 30,000", () => {
    const a = base({ plan: "none", paidUntil: null });
    expect(quote(a, { kind: "buy" }).amountCents).toBe(3_000_000);
  });

  it("only lets an account try before buying once", () => {
    expect(canChoosePlan(base(), "try_to_buy")).toBeNull();
    expect(canChoosePlan(base({ trialMonthsPaid: 3 }), "try_to_buy")).toMatch(/used/);
  });

  it("reminds, then gives a grace week, then locks", () => {
    const a = base();
    expect(access(a, d("2027-01-01T00:00:00Z")).state).toBe("active");
    expect(access(a, d("2027-01-07T00:00:00Z")).state).toBe("due_soon");
    expect(access(a, d("2027-01-12T00:00:00Z"))).toMatchObject({ state: "grace", canUse: true });
    expect(access(a, d("2027-01-17T00:00:01Z"))).toMatchObject({ state: "locked", canUse: false });
    expect(access(base({ plan: "free", paidUntil: null }), d("2030-01-01T00:00:00Z")).state).toBe("free");
    // New accounts get a free week from sign-up, then the grace week, then locked.
    const fresh = base({ plan: "none", paidUntil: null });
    expect(access(fresh, d("2026-12-02T00:00:00Z")).state).toBe("active");
    expect(access(fresh, d("2026-12-10T00:00:00Z")).state).toBe("grace");
    expect(access(fresh, d("2026-12-16T00:00:00Z")).state).toBe("locked");
  });

  it("counts from the old due date during grace, from today once locked", () => {
    const a = base();
    expect(applyPayment(a, { kind: "months", count: 1 }, d("2027-01-12T00:00:00Z")).paidUntil!.toISOString()).toBe("2027-02-10T00:00:00.000Z");
    expect(applyPayment(a, { kind: "months", count: 1 }, d("2027-03-01T00:00:00Z")).paidUntil!.toISOString()).toBe("2027-04-01T00:00:00.000Z");
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("paying Billie", () => {
  let store: typeof import("@/lib/billing-store");
  let db: typeof import("@/db").db;
  let schema: typeof import("@/db").schema;
  let ownerId: number;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ||= "test-secret-test-secret-test-secret!";
    execSync("node scripts/migrate.mjs", { env: { ...process.env, DATABASE_URL: url } });
    ({ db, schema } = await import("@/db"));
    store = await import("@/lib/billing-store");
    const [o] = await db.insert(schema.owners).values({ name: "O", businessName: "B", email: `b${Date.now()}@example.com`, passwordHash: "x" });
    ownerId = o.insertId;
  });

  it("new accounts start with no plan and a free week", async () => {
    const a = await store.getOwnerAccess(ownerId);
    expect(a?.state).toBe("active");
    expect(await store.lockedMessage(ownerId)).toBeNull();
  });

  it("sends an M-Pesa prompt and adds the month once Safaricom confirms", async () => {
    const http = await import("node:http");
    const bodies: Record<string, unknown>[] = [];
    const server = http.createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        res.setHeader("Content-Type", "application/json");
        if (req.url!.startsWith("/oauth")) return res.end(JSON.stringify({ access_token: "T", expires_in: "3599" }));
        bodies.push(JSON.parse(b));
        res.end(JSON.stringify({ MerchantRequestID: "M1", CheckoutRequestID: `ws_CO_${ownerId}_${Date.now()}`, ResponseCode: "0", ResponseDescription: "ok" }));
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    process.env.MPESA_BASE_URL = `http://localhost:${(server.address() as { port: number }).port}`;
    try {
      await expect(store.startBillingPayment(ownerId, { kind: "months", count: 1 }, "254712345678")).rejects.toThrow(/not ready|Choose/);
      const { encrypt } = await import("@/lib/crypto");
      await db.delete(schema.platformSettings);
      await db.insert(schema.platformSettings).values({ id: 1, mpesaShortcode: "3172659", mpesaTillNumber: "3374309", mpesaConsumerKeyEnc: encrypt("k"), mpesaConsumerSecretEnc: encrypt("s"), mpesaPasskeyEnc: encrypt("p") });
      await expect(store.startBillingPayment(ownerId, { kind: "months", count: 1 }, "254712345678")).rejects.toThrow(/Choose/);
      await store.choosePlan(ownerId, "try_to_buy");
      const r = await store.startBillingPayment(ownerId, { kind: "months", count: 1 }, "254712345678");
      expect(r.amountCents).toBe(100_000);
      expect(bodies[0]).toMatchObject({ Amount: 1000, PartyB: "3374309", TransactionType: "CustomerBuyGoodsOnline" });
      expect(String(bodies[0].CallBackURL)).toMatch(/\/api\/billing\/callback\/[0-9a-f]{32}$/);

      const [row] = await db.select().from(schema.billingPayments).where(eq(schema.billingPayments.id, r.paymentId));
      const now = new Date();
      await store.settleBillingPayment(row.checkoutRequestId!, { resultCode: 0, receiptNumber: "TLK1ABC234", amount: 1000 }, now);
      await store.settleBillingPayment(row.checkoutRequestId!, { resultCode: 0, receiptNumber: "TLK1ABC234", amount: 1000 }, now); // Safaricom retried
      expect(await store.checkBillingPayment(ownerId, r.paymentId)).toEqual({ status: "paid" });
      const [o] = await db.select().from(schema.owners).where(eq(schema.owners.id, ownerId));
      expect(o).toMatchObject({ plan: "try_to_buy", trialMonthsPaid: 1, buyCreditCents: 100_000 });
      // The month is added after the free week.
      expect(o.paidUntil!.getTime()).toBeGreaterThan(Date.now() + 33 * 86400_000);

      // A cancelled prompt adds nothing.
      const r2 = await store.startBillingPayment(ownerId, { kind: "months", count: 1 }, "254712345678");
      const [row2] = await db.select().from(schema.billingPayments).where(eq(schema.billingPayments.id, r2.paymentId));
      await store.settleBillingPayment(row2.checkoutRequestId!, { resultCode: 1032, resultDesc: "Cancelled" });
      expect(await store.checkBillingPayment(ownerId, r2.paymentId)).toMatchObject({ status: "failed", message: /cancelled/ });
      const [o2] = await db.select().from(schema.owners).where(eq(schema.owners.id, ownerId));
      expect(o2.trialMonthsPaid).toBe(1);
    } finally {
      server.close();
      delete process.env.MPESA_BASE_URL;
    }
  });

  it("locks an unpaid account and unlocks it when Billie records a payment", async () => {
    await db.update(schema.owners).set({ plan: "monthly", paidUntil: new Date(Date.now() - 10 * 86400_000) }).where(eq(schema.owners.id, ownerId));
    expect(await store.lockedMessage(ownerId)).toMatch(/paused/);
    const next = await store.recordManualPayment(ownerId, { kind: "months", count: 1 }, { mpesaCode: "tlk9xyz123", recordedBy: "Kibiru" });
    expect(next.paidUntil!.getTime()).toBeGreaterThan(Date.now() + 27 * 86400_000);
    expect(await store.lockedMessage(ownerId)).toBeNull();
    const history = await store.billingHistory(ownerId);
    expect(history[0]).toMatchObject({ method: "manual", status: "paid", amountCents: 150_000, mpesaCode: "TLK9XYZ123" });
  });
});
