"use server";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { BillingError, TRIAL_MONTHS, type Plan, type Purchase } from "@/lib/billing";
import { getPlatformSettings, recordManualPayment } from "@/lib/billing-store";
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
    revalidatePath("/admin");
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
  revalidatePath("/admin");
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
