import "server-only";
import { createHmac } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { decrypt } from "./crypto";
import { MpesaError, resultMessage, stkPush, stkQuery, type MpesaConfig } from "./mpesa";
import { access, applyPayment, BillingError, canChoosePlan, quote, type Account, type Plan, type Purchase } from "./billing";

type Owner = typeof schema.owners.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function accountOf(o: Owner): Account {
  return {
    plan: o.plan,
    paidUntil: o.paidUntil,
    createdAt: o.createdAt,
    trialMonthsPaid: o.trialMonthsPaid,
    buyCreditCents: o.buyCreditCents,
    paused: o.pausedAt !== null && o.pausedAt !== undefined,
  };
}

export async function getOwnerAccess(ownerId: number, now = new Date()) {
  const [o] = await db.select().from(schema.owners).where(eq(schema.owners.id, ownerId));
  if (!o) return null;
  return access(accountOf(o), now);
}

/** Message for a till or form when the owner's account is read-only, else null. */
export async function lockedMessage(ownerId: number): Promise<string | null> {
  const a = await getOwnerAccess(ownerId);
  if (!a || a.canUse) return null;
  if (a.pausedByBillie) return "Billie is paused for this shop. The owner should contact Billie.";
  return "Billie is paused for this shop because the subscription is unpaid. The owner can pay in Billing to carry on.";
}

// ---- Billie's own M-Pesa account (where owners pay) ----

export async function getPlatformSettings() {
  const [s] = await db.select().from(schema.platformSettings).where(eq(schema.platformSettings.id, 1));
  return s ?? null;
}

export async function platformMpesaConfig(): Promise<MpesaConfig | null> {
  const s = await getPlatformSettings();
  if (!s || !s.mpesaShortcode || !s.mpesaConsumerKeyEnc || !s.mpesaConsumerSecretEnc || !s.mpesaPasskeyEnc) return null;
  return {
    env: s.mpesaEnv,
    type: s.mpesaType,
    shortcode: s.mpesaShortcode,
    tillNumber: s.mpesaTillNumber,
    consumerKey: decrypt(s.mpesaConsumerKeyEnc),
    consumerSecret: decrypt(s.mpesaConsumerSecretEnc),
    passkey: decrypt(s.mpesaPasskeyEnc),
  };
}

export function billingCallbackToken() {
  const secret = process.env.SECRETS_KEY || process.env.SESSION_SECRET || "";
  return createHmac("sha256", secret).update("billing-callback").digest("hex").slice(0, 32);
}

export function billingCallbackUrl() {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return `${base}/api/billing/callback/${billingCallbackToken()}`;
}

// ---- Plans and payments ----

export async function choosePlan(ownerId: number, plan: Plan) {
  const [o] = await db.select().from(schema.owners).where(eq(schema.owners.id, ownerId));
  if (!o) throw new BillingError("Account not found");
  const why = canChoosePlan(accountOf(o), plan);
  if (why) throw new BillingError(why);
  await db.update(schema.owners).set({ plan }).where(eq(schema.owners.id, ownerId));
}

function purchaseOf(row: { kind: "months" | "buy" | "year"; units: number }): Purchase {
  return row.kind === "buy" ? { kind: "buy" } : { kind: row.kind, count: row.units };
}

/** Adds the paid time to the owner's account. Must run inside a transaction. */
async function creditOwner(tx: Tx, ownerId: number, p: Purchase, now: Date) {
  const [o] = await tx.select().from(schema.owners).where(eq(schema.owners.id, ownerId)).for("update");
  if (!o) throw new BillingError("Account not found");
  const next = applyPayment(accountOf(o), p, now);
  await tx
    .update(schema.owners)
    .set({ plan: next.plan, paidUntil: next.paidUntil, trialMonthsPaid: next.trialMonthsPaid, buyCreditCents: next.buyCreditCents })
    .where(eq(schema.owners.id, ownerId));
  return next;
}

/** Sends an M-Pesa prompt to the owner's phone for the chosen payment. */
export async function startBillingPayment(ownerId: number, p: Purchase, phone: string) {
  const cfg = await platformMpesaConfig();
  if (!cfg) throw new BillingError("Paying by M-Pesa prompt is not ready yet. Contact Billie to pay.");
  const [o] = await db.select().from(schema.owners).where(eq(schema.owners.id, ownerId));
  if (!o) throw new BillingError("Account not found");
  const q = quote(accountOf(o), p);
  if (q.amountCents <= 0) throw new BillingError("Nothing to pay");
  const amount = Math.ceil(q.amountCents / 100);
  try {
    const r = await stkPush(cfg, {
      phone,
      amount,
      reference: `BILLIE${o.id}`,
      description: "Billie",
      callbackUrl: billingCallbackUrl(),
    });
    const [res] = await db.insert(schema.billingPayments).values({
      ownerId,
      kind: p.kind,
      units: p.kind === "buy" ? 1 : p.count,
      amountCents: amount * 100,
      method: "mpesa",
      checkoutRequestId: r.checkoutRequestId,
      phone,
    });
    return { paymentId: res.insertId, amountCents: amount * 100 };
  } catch (e) {
    if (e instanceof MpesaError) throw new BillingError(e.message);
    throw e;
  }
}

/** Records Safaricom's answer. Safe to call more than once: time is only added the first time. */
export async function settleBillingPayment(
  checkoutRequestId: string,
  result: { resultCode: number; resultDesc?: string; receiptNumber?: string; amount?: number },
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.billingPayments)
      .where(eq(schema.billingPayments.checkoutRequestId, checkoutRequestId))
      .for("update");
    if (!row || row.status !== "pending") return row ?? null;
    const fail = async (code: string, desc: string) => {
      await tx.update(schema.billingPayments).set({ status: "failed", resultDesc: desc.slice(0, 255) }).where(eq(schema.billingPayments.id, row.id));
      return { ...row, status: "failed" as const, resultDesc: desc, resultCode: code };
    };
    if (result.resultCode !== 0) return fail(String(result.resultCode), resultMessage(result.resultCode, result.resultDesc));
    if (result.amount !== undefined && Math.round(result.amount * 100) < row.amountCents) {
      return fail("amount", `Paid KES ${result.amount}, expected KES ${row.amountCents / 100}`);
    }
    let next: Account;
    try {
      next = await creditOwner(tx, row.ownerId, purchaseOf(row), now);
    } catch (e) {
      // e.g. the plan changed while the prompt was open. The money arrived, so keep a record for Billie to sort out.
      const msg = e instanceof Error ? e.message : "Could not apply payment";
      await tx
        .update(schema.billingPayments)
        .set({ status: "paid", mpesaCode: result.receiptNumber ?? null, paidAt: now, note: `Not applied: ${msg}`.slice(0, 255) })
        .where(eq(schema.billingPayments.id, row.id));
      return { ...row, status: "paid" as const };
    }
    await tx
      .update(schema.billingPayments)
      .set({ status: "paid", mpesaCode: result.receiptNumber ?? null, paidAt: now, paidUntilAfter: next.paidUntil, resultDesc: result.resultDesc ?? null })
      .where(eq(schema.billingPayments.id, row.id));
    return { ...row, status: "paid" as const };
  });
}

export type BillingPayStatus = { status: "pending" } | { status: "paid" } | { status: "failed"; message: string };

/** The billing page asks this every few seconds while the owner is paying. */
export async function checkBillingPayment(ownerId: number, paymentId: number): Promise<BillingPayStatus> {
  const [row] = await db
    .select()
    .from(schema.billingPayments)
    .where(and(eq(schema.billingPayments.id, paymentId), eq(schema.billingPayments.ownerId, ownerId)));
  if (!row) return { status: "failed", message: "Payment not found" };
  let current: { status: string; resultDesc?: string | null } = row;
  const age = Date.now() - row.createdAt.getTime();
  if (row.status === "pending" && row.checkoutRequestId && age > 15_000) {
    const cfg = await platformMpesaConfig();
    if (cfg) {
      try {
        const q = await stkQuery(cfg, row.checkoutRequestId);
        if (q.ResultCode !== undefined && q.ResultCode !== null && q.ResultCode !== "") {
          current = (await settleBillingPayment(row.checkoutRequestId, { resultCode: Number(q.ResultCode), resultDesc: q.ResultDesc })) ?? current;
        }
      } catch {
        // still processing
      }
    }
    if (current.status === "pending" && age > 120_000) {
      current = (await settleBillingPayment(row.checkoutRequestId, { resultCode: 1019, resultDesc: "Timed out" })) ?? current;
    }
  }
  if (current.status === "paid") return { status: "paid" };
  if (current.status === "failed") return { status: "failed", message: current.resultDesc || "M-Pesa payment failed" };
  return { status: "pending" };
}

/** Billie (admin) records money received another way, e.g. paid straight to the till. */
export async function recordManualPayment(
  ownerId: number,
  p: Purchase,
  opts: { amountCents?: number; mpesaCode?: string; note?: string; recordedBy: string },
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const [o] = await tx.select().from(schema.owners).where(eq(schema.owners.id, ownerId));
    if (!o) throw new BillingError("Account not found");
    const amountCents = opts.amountCents ?? quote(accountOf(o), p).amountCents;
    const next = await creditOwner(tx, ownerId, p, now);
    await tx.insert(schema.billingPayments).values({
      ownerId,
      kind: p.kind,
      units: p.kind === "buy" ? 1 : p.count,
      amountCents,
      method: "manual",
      status: "paid",
      mpesaCode: opts.mpesaCode?.toUpperCase() || null,
      note: opts.note || null,
      recordedBy: opts.recordedBy,
      paidUntilAfter: next.paidUntil,
      paidAt: now,
    });
    return next;
  });
}

export async function billingHistory(ownerId: number, limit = 50) {
  return db
    .select()
    .from(schema.billingPayments)
    .where(eq(schema.billingPayments.ownerId, ownerId))
    .orderBy(desc(schema.billingPayments.createdAt), desc(schema.billingPayments.id))
    .limit(limit);
}

// ---- Platform admin (Kibiru) ----

/** Emails in BILLIE_ADMIN_EMAILS (separated by commas, semicolons or spaces; quotes ignored). */
export function adminEmails(): string[] {
  return (process.env.BILLIE_ADMIN_EMAILS || "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().replace(/^["'<]+|[">']+$/g, "").toLowerCase())
    .filter(Boolean);
}

/** Emails in BILLIE_ADMIN_EMAILS can open /admin. */
export function isAdminEmail(email: string) {
  return adminEmails().includes(email.trim().toLowerCase());
}
