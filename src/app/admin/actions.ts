"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { addMonths, BillingError, dueAt, TRIAL_MONTHS, type Plan, type Purchase } from "@/lib/billing";
import { accountOf, getPlatformSettings, recordManualPayment } from "@/lib/billing-store";
import { encrypt } from "@/lib/crypto";
import { str, type FormState } from "@/lib/form";
import { toCents } from "@/lib/money";

/** Money received outside the M-Pesa prompt (e.g. paid to the till, cash, bank). */
export async function adminRecordPayment(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const ownerId = Number(fd.get("ownerId"));
  const kind = str(fd, "kind");
  const units = Number(str(fd, "units") || "1");
  let p: Purchase;
  if (kind === "buy") p = { kind: "buy" };
  else if (kind === "months" || kind === "year") p = { kind, count: units };
  else return { error: "Choose what the payment is for" };
  const amountText = str(fd, "amount");
  const amountCents = amountText ? toCents(amountText) : undefined;
  if (amountCents !== undefined && (!Number.isFinite(amountCents) || amountCents < 0)) return { error: "Enter the amount in shillings" };
  try {
    const next = await recordManualPayment(ownerId, p, {
      amountCents,
      mpesaCode: str(fd, "code") || undefined,
      note: str(fd, "note") || undefined,
      recordedBy: admin.name,
    });
    revalidatePath(`/admin/owners/${ownerId}`);
    revalidatePath("/admin", "layout");
    return { ok: `Payment recorded. Paid until ${next.paidUntil?.toISOString().slice(0, 10)}.` };
  } catch (e) {
    if (e instanceof BillingError) return { error: e.message };
    throw e;
  }
}

const PLANS: Plan[] = ["none", "monthly", "try_to_buy", "owned", "free"];

/** Direct correction of an account: plan, paid-until date, try-before-buying progress. */
export async function adminUpdateAccount(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const ownerId = Number(fd.get("ownerId"));
  const plan = str(fd, "plan") as Plan;
  if (!PLANS.includes(plan)) return { error: "Choose a plan" };
  const dateText = str(fd, "paidUntil");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return { error: "Enter the paid-until date" };
  // End of that day in Nairobi.
  const paidUntil = new Date(`${dateText}T23:59:59+03:00`);
  if (Number.isNaN(paidUntil.getTime())) return { error: "That date is not valid" };
  const trialMonthsPaid = Number(str(fd, "trialMonthsPaid") || "0");
  if (!Number.isInteger(trialMonthsPaid) || trialMonthsPaid < 0 || trialMonthsPaid > TRIAL_MONTHS) return { error: `Try-before-buying months must be 0 to ${TRIAL_MONTHS}` };
  const credit = toCents(str(fd, "credit") || "0");
  if (!Number.isFinite(credit) || credit < 0) return { error: "Enter the credit in shillings" };
  await db
    .update(schema.owners)
    .set({ plan, paidUntil, trialMonthsPaid, buyCreditCents: credit })
    .where(eq(schema.owners.id, ownerId));
  revalidatePath(`/admin/owners/${ownerId}`);
  revalidatePath("/admin", "layout");
  return { ok: "Account updated." };
}

/** The M-Pesa account (Daraja app) that owners pay Billie into. */
export async function adminUpdateMpesa(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const current = await getPlatformSettings();
  const type = str(fd, "mpesaType") === "paybill" ? "paybill" : "till";
  const env = str(fd, "mpesaEnv") === "production" ? "production" : "sandbox";
  const shortcode = str(fd, "mpesaShortcode");
  const till = str(fd, "mpesaTillNumber");
  const key = str(fd, "consumerKey");
  const secret = str(fd, "consumerSecret");
  const passkey = str(fd, "passkey");
  if (!/^\d{5,7}$/.test(shortcode)) return { error: "Enter the business short code (5 to 7 digits)" };
  if (type === "till" && till && !/^\d{5,8}$/.test(till)) return { error: "The till number should be 5 to 8 digits" };
  if (!(key || current?.mpesaConsumerKeyEnc) || !(secret || current?.mpesaConsumerSecretEnc) || !(passkey || current?.mpesaPasskeyEnc)) {
    return { error: "Enter the consumer key, consumer secret and passkey" };
  }
  const values = {
    mpesaEnv: env,
    mpesaType: type,
    mpesaShortcode: shortcode,
    mpesaTillNumber: till || null,
    ...(key ? { mpesaConsumerKeyEnc: encrypt(key) } : {}),
    ...(secret ? { mpesaConsumerSecretEnc: encrypt(secret) } : {}),
    ...(passkey ? { mpesaPasskeyEnc: encrypt(passkey) } : {}),
  } as const;
  if (current) await db.update(schema.platformSettings).set(values).where(eq(schema.platformSettings.id, 1));
  else await db.insert(schema.platformSettings).values({ id: 1, ...values });
  revalidatePath("/admin/settings");
  return { ok: "Saved. Owners can now pay Billie by M-Pesa prompt." };
}

function refresh(ownerId: number) {
  revalidatePath(`/admin/owners/${ownerId}`);
  revalidatePath("/admin", "layout");
}

async function ownerOr404(ownerId: number) {
  const [o] = await db.select().from(schema.owners).where(eq(schema.owners.id, ownerId));
  return o ?? null;
}

/** Free extra time: days or months added to the paid-until date (from today if it has passed). */
export async function adminExtend(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const ownerId = Number(fd.get("ownerId"));
  const o = await ownerOr404(ownerId);
  if (!o) return { error: "Account not found" };
  const [n, unit] = str(fd, "extend").split(":");
  const count = Number(n);
  if (!Number.isInteger(count) || count < 1 || count > 366 || (unit !== "days" && unit !== "months")) return { error: "Choose how long" };
  const now = new Date();
  const due = dueAt(accountOf(o));
  const from = due > now ? due : now;
  const paidUntil = unit === "months" ? addMonths(from, count) : new Date(from.getTime() + count * 86_400_000);
  await db.update(schema.owners).set({ paidUntil }).where(eq(schema.owners.id, ownerId));
  refresh(ownerId);
  return { ok: `Added ${count} ${unit === "days" ? (count === 1 ? "day" : "days") : count === 1 ? "month" : "months"}. Paid until ${paidUntil.toISOString().slice(0, 10)}.` };
}

/** Pause (read-only) or unpause an account by hand, whatever it has paid. */
export async function adminSetPaused(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const ownerId = Number(fd.get("ownerId"));
  const pause = str(fd, "pause") === "1";
  if (!(await ownerOr404(ownerId))) return { error: "Account not found" };
  await db.update(schema.owners).set({ pausedAt: pause ? new Date() : null }).where(eq(schema.owners.id, ownerId));
  refresh(ownerId);
  return { ok: pause ? "Paused. Their shops can look at records but can't sell or make changes." : "Unpaused. Their shops can sell again." };
}

/** Make an account free (e.g. the pilot shop), or put it back on a paid plan. */
export async function adminSetFree(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const ownerId = Number(fd.get("ownerId"));
  const o = await ownerOr404(ownerId);
  if (!o) return { error: "Account not found" };
  const free = str(fd, "free") === "1";
  if (free) {
    await db.update(schema.owners).set({ plan: "free" }).where(eq(schema.owners.id, ownerId));
  } else {
    // Back to paying: monthly from today, with a week to pay.
    const paidUntil = new Date(Date.now() + 7 * 86_400_000);
    await db.update(schema.owners).set({ plan: "monthly", paidUntil }).where(eq(schema.owners.id, ownerId));
  }
  refresh(ownerId);
  return { ok: free ? "This account is now free." : "Back on the monthly plan, with 7 days to pay." };
}

/** Private notes, and contact details, for a customer. */
export async function adminSaveCustomer(_: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const ownerId = Number(fd.get("ownerId"));
  if (!(await ownerOr404(ownerId))) return { error: "Account not found" };
  const businessName = str(fd, "businessName");
  const name = str(fd, "name");
  const phone = str(fd, "phone");
  const note = str(fd, "adminNote");
  if (!businessName || !name) return { error: "Enter the business and owner names" };
  if (businessName.length > 160 || name.length > 120) return { error: "That name is too long" };
  if (phone && !/^\+?[\d ]{9,15}$/.test(phone)) return { error: "Enter the phone number in digits, e.g. 0722 123456" };
  if (note.length > 5000) return { error: "The note is too long" };
  await db
    .update(schema.owners)
    .set({ businessName, name, phone: phone || null, adminNote: note || null })
    .where(eq(schema.owners.id, ownerId));
  refresh(ownerId);
  return { ok: "Saved." };
}

/**
 * Takes a payment recorded by mistake out of the totals. The paid-until date is not
 * changed: fix it in "Change account" if needed.
 */
export async function adminCancelPayment(_: FormState, fd: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const id = Number(fd.get("paymentId"));
  const [p] = await db.select().from(schema.billingPayments).where(eq(schema.billingPayments.id, id));
  if (!p) return { error: "Payment not found" };
  if (p.method !== "manual" || p.status !== "paid") return { error: "Only payments you recorded by hand can be cancelled" };
  await db
    .update(schema.billingPayments)
    .set({ status: "failed", resultDesc: `Cancelled by ${admin.name}`.slice(0, 255) })
    .where(eq(schema.billingPayments.id, id));
  refresh(p.ownerId);
  return { ok: "Payment cancelled. Check the paid-until date in Change account." };
}
