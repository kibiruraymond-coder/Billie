// Payments made straight to the till (Safaricom C2B).
import { beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { eq } from "drizzle-orm";
import { parseC2b } from "@/lib/mpesa";

describe("C2B payment notices", () => {
  it("reads the amount, code and payer's name", () => {
    expect(
      parseC2b({ TransID: "tlk1abc234", TransAmount: "450.00", FirstName: "John", MiddleName: "", LastName: "Kamau", MSISDN: "2547 ***** 126", BillRefNumber: "" }),
    ).toMatchObject({ transId: "TLK1ABC234", amountCents: 45000, payerName: "JOHN KAMAU", phone: "2547 ***** 126", billRef: null });
    expect(parseC2b({ TransID: "X1", TransAmount: "0" })).toBeNull();
    expect(parseC2b(null)).toBeNull();
  });
});

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("using a till payment for a sale", () => {
  let tp: typeof import("@/lib/till-payments");
  let db: typeof import("@/db").db;
  let schema: typeof import("@/db").schema;
  let ownerId: number, shopId: number, soapId: number;
  const run = Date.now().toString(36).toUpperCase();

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    process.env.SESSION_SECRET ||= "test-secret-test-secret-test-secret!";
    execSync("node scripts/migrate.mjs", { env: { ...process.env, DATABASE_URL: url } });
    ({ db, schema } = await import("@/db"));
    tp = await import("@/lib/till-payments");
    const [o] = await db.insert(schema.owners).values({ name: "O", businessName: "T", email: `c${Date.now()}@example.com`, passwordHash: "x" });
    ownerId = o.insertId;
    const [s] = await db.insert(schema.shops).values({ ownerId, name: "C2B shop" });
    shopId = s.insertId;
    const [p] = await db.insert(schema.products).values({ ownerId, name: "Soap", priceCents: 12050 });
    soapId = p.insertId;
  });

  const seller = () => ({ ownerId, shopId, staffId: 7, name: "Akinyi", role: "cashier" as const, shiftId: null });

  it("saves each notice once and lists it until it is used", async () => {
    const notice = { TransID: `A${run}`, TransAmount: "121", FirstName: "MARY" };
    await tp.recordTillPayment(shopId, notice);
    await tp.recordTillPayment(shopId, notice); // Safaricom retried
    await tp.recordTillPayment(shopId, { TransID: `B${run}`, TransAmount: "50", FirstName: "PETER" });
    const list = await tp.unclaimedTillPayments(shopId);
    expect(list.map((l) => l.payerName)).toEqual(["PETER", "MARY"]);

    const small = list.find((l) => l.payerName === "PETER")!;
    await expect(tp.saleFromTillPayment(seller(), [{ productId: soapId, quantity: 1 }], small.id)).rejects.toThrow(/less than the total/);

    const mary = list.find((l) => l.payerName === "MARY")!;
    // KES 120.50 rounds up to KES 121 on M-Pesa.
    const sale = await tp.saleFromTillPayment(seller(), [{ productId: soapId, quantity: 1 }], mary.id);
    expect(sale).toMatchObject({ totalCents: 12050, mpesaCode: `A${run}`, payerName: "MARY" });
    await expect(tp.saleFromTillPayment(seller(), [{ productId: soapId, quantity: 1 }], mary.id)).rejects.toThrow(/already used/);
    await expect(tp.saleFromTillPayment({ ...seller(), shopId: shopId + 999 }, [{ productId: soapId, quantity: 1 }], small.id)).rejects.toThrow(/not found/);

    const [pay] = await db.select().from(schema.payments).where(eq(schema.payments.saleId, sale.saleId));
    expect(pay).toMatchObject({ method: "mpesa", reference: `A${run}`, manual: false, payerName: "MARY" });
    expect((await tp.unclaimedTillPayments(shopId)).map((l) => l.payerName)).toEqual(["PETER"]);
  });

  it("registers the shop's address with Safaricom", async () => {
    const http = await import("node:http");
    const bodies: Record<string, string>[] = [];
    const server = http.createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        res.setHeader("Content-Type", "application/json");
        if (req.url!.startsWith("/oauth")) return res.end(JSON.stringify({ access_token: "T", expires_in: "3599" }));
        bodies.push(JSON.parse(b));
        res.end(JSON.stringify({ OriginatorCoversationID: "1", ResponseCode: "0", ResponseDescription: "success" }));
      });
    });
    await new Promise<void>((r) => server.listen(0, r));
    process.env.MPESA_BASE_URL = `http://localhost:${(server.address() as { port: number }).port}`;
    try {
      const { encrypt } = await import("@/lib/crypto");
      await db
        .update(schema.shops)
        .set({ mpesaEnabled: true, mpesaShortcode: "3172659", mpesaTillNumber: "3374309", mpesaConsumerKeyEnc: encrypt("k"), mpesaConsumerSecretEnc: encrypt("s"), mpesaPasskeyEnc: encrypt("p") })
        .where(eq(schema.shops.id, shopId));
      const [shop] = await db.select().from(schema.shops).where(eq(schema.shops.id, shopId));
      await tp.registerTillPayments(shop);
      expect(bodies[0]).toMatchObject({ ShortCode: "3172659", ResponseType: "Completed" });
      expect(bodies[0].ConfirmationURL).toMatch(new RegExp(`/api/pay/c2b/${shopId}/[0-9a-f]{32}/confirm$`));
      expect(bodies[0].ConfirmationURL.toLowerCase()).not.toMatch(/mpesa|safaricom/);
      const [after] = await db.select().from(schema.shops).where(eq(schema.shops.id, shopId));
      expect(after.c2bRegisteredAt).not.toBeNull();
    } finally {
      server.close();
      delete process.env.MPESA_BASE_URL;
    }
  });
});
