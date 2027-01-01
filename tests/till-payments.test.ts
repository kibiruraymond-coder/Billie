// Payments made straight to the till (Safaricom C2B).
import { beforeAll, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { eq } from "drizzle-orm";
import { parseC2b } from "@/lib/mpesa";
import { connectionKey, tillConnection, tillProblem } from "@/lib/till-connection";

describe("C2B payment notices", () => {
  it("reads the amount, code and payer's name", () => {
    expect(
      parseC2b({ TransID: "tlk1abc234", TransAmount: "450.00", FirstName: "John", MiddleName: "", LastName: "Kamau", MSISDN: "2547 ***** 126", BillRefNumber: "" }),
    ).toMatchObject({ transId: "TLK1ABC234", amountCents: 45000, payerName: "JOHN KAMAU", phone: "2547 ***** 126", billRef: null });
    expect(parseC2b({ TransID: "X1", TransAmount: "0" })).toBeNull();
    expect(parseC2b(null)).toBeNull();
  });
});

describe("is the till really connected", () => {
  const URL_ = "https://billie.example/confirm";
  const base = {
    mpesaEnabled: true, mpesaEnv: "production" as const, mpesaType: "till" as const,
    mpesaShortcode: "3172659", mpesaTillNumber: "3374309",
    c2bRegisteredAt: new Date(), c2bRegisteredUrl: URL_, c2bRegisteredFor: "production:3172659:3374309",
  };
  it("notices when the till, store number, mode or address changed", () => {
    expect(connectionKey(base)).toBe(base.c2bRegisteredFor);
    expect(tillConnection(base, URL_)).toBe("ok");
    expect(tillConnection({ ...base, mpesaTillNumber: "6930174" }, URL_)).toBe("changed");
    expect(tillConnection({ ...base, mpesaShortcode: "999999" }, URL_)).toBe("changed");
    expect(tillConnection({ ...base, mpesaEnv: "sandbox", c2bRegisteredFor: null }, URL_)).toBe("testing");
    expect(tillConnection({ ...base, c2bRegisteredFor: null }, URL_)).toBe("unverified");
    expect(tillConnection(base, "https://new.example/confirm")).toBe("moved");
    expect(tillConnection({ ...base, c2bRegisteredAt: null }, URL_)).toBe("none");
  });
  it("warns the cashier only when payments are not arriving", () => {
    expect(tillProblem("ok", new Date())).toBeNull();
    expect(tillProblem("ok", null)).toMatch(/has reached Billie yet/);
    expect(tillProblem("unverified", new Date())).toBeNull();
    expect(tillProblem("unverified", new Date(Date.now() - 2 * 24 * 3600_000))).toMatch(/connecting again/);
    expect(tillProblem("changed", new Date())).toMatch(/do not reach Billie/);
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

  it("notices when the web host blocks calls that are not from a browser", async () => {
    const http = await import("node:http");
    let mode = "ok";
    const seen: string[] = [];
    const server = http.createServer((req, res) => {
      seen.push(`${req.method} ${req.url}`);
      if (mode === "blocked") {
        res.statusCode = 403;
        return res.end("<title>Checking your browser before accessing</title>");
      }
      res.end(JSON.stringify({ ResultCode: 0, ResultDesc: "Accepted" }));
    });
    await new Promise<void>((r) => server.listen(0, r));
    const before = process.env.APP_URL;
    process.env.APP_URL = `http://localhost:${(server.address() as { port: number }).port}`;
    try {
      expect(await tp.tillAddressProblem(shopId)).toBeNull();
      expect(seen[0]).toMatch(/^POST .*\/validate$/);
      mode = "blocked";
      expect(await tp.tillAddressProblem(shopId)).toMatch(/error 403.*blocks Safaricom.*press Disable/);
    } finally {
      await new Promise((r) => server.close(r));
      expect(await tp.tillAddressProblem(shopId)).toMatch(/could not be reached/);
      // On Hostinger's temporary address the owner can't switch the block off.
      process.env.APP_URL = "https://some-shop.hostingersite.com";
      const real = globalThis.fetch;
      globalThis.fetch = async () => new Response("<title>Checking your browser</title>", { status: 403 });
      const temp = await tp.tillAddressProblem(shopId);
      globalThis.fetch = real;
      expect(temp).toMatch(/own domain/);
      expect(temp).not.toMatch(/Disable/);
      if (before === undefined) delete process.env.APP_URL;
      else process.env.APP_URL = before;
    }
  });

  it("registers the shop's address with Safaricom", async () => {
    const http = await import("node:http");
    const bodies: Record<string, string>[] = [];
    let taken = false;
    const server = http.createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        res.setHeader("Content-Type", "application/json");
        if (req.url!.startsWith("/oauth")) return res.end(JSON.stringify({ access_token: "T", expires_in: "3599" }));
        bodies.push(JSON.parse(b));
        if (taken) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ errorMessage: "URLs are already registered" }));
        }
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
      expect(after.c2bRegisteredFor).toBe("sandbox:3172659:3374309");

      // "Already registered" is fine for the store number we connected, but not for another one.
      taken = true;
      await tp.registerTillPayments({ ...after, mpesaTillNumber: "6930174" });
      await expect(tp.registerTillPayments({ ...after, mpesaShortcode: "555555" })).rejects.toThrow(/URL Management/);
      await expect(tp.registerTillPayments({ ...after, c2bRegisteredFor: null })).rejects.toThrow(/URL Management/);
    } finally {
      server.close();
      delete process.env.MPESA_BASE_URL;
    }
  });
});
