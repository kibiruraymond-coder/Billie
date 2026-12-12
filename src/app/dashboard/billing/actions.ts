"use server";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth";
import { BillingError, type Plan, type Purchase } from "@/lib/billing";
import { checkBillingPayment, choosePlan, startBillingPayment, type BillingPayStatus } from "@/lib/billing-store";
import { str, type FormState } from "@/lib/form";
import { normaliseKenyanPhone } from "@/lib/phone";

// These stay open when the account is read-only, so the owner can always pay.

export async function choosePlanAction(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireOwner();
  const plan = str(fd, "plan") as Plan;
  if (plan !== "monthly" && plan !== "try_to_buy") return { error: "Choose a plan" };
  try {
    await choosePlan(owner.id, plan);
  } catch (e) {
    if (e instanceof BillingError) return { error: e.message };
    throw e;
  }
  revalidatePath("/dashboard", "layout");
  return { ok: plan === "monthly" ? "You're on the monthly plan." : "You're on try before buying." };
}

/** "months:3", "buy" or "year:1" from the billing page. */
function parsePurchase(key: string): Purchase | null {
  const [kind, n] = key.split(":");
  if (kind === "buy") return { kind: "buy" };
  const count = Number(n);
  if ((kind === "months" || kind === "year") && Number.isInteger(count)) return { kind, count };
  return null;
}

export async function startBillingPay(input: { option: string; phone: string }) {
  const owner = await requireOwner();
  const p = parsePurchase(String(input.option));
  if (!p) return { ok: false as const, error: "Choose what to pay for" };
  const phone = normaliseKenyanPhone(String(input.phone));
  if (!phone) return { ok: false as const, error: "Enter a Safaricom number like 0712 345 678" };
  try {
    const r = await startBillingPayment(owner.id, p, phone);
    return { ok: true as const, ...r };
  } catch (e) {
    if (e instanceof BillingError) return { ok: false as const, error: e.message };
    console.error(e);
    return { ok: false as const, error: "Something went wrong. Try again." };
  }
}

export async function checkBillingPay(paymentId: number): Promise<BillingPayStatus> {
  const owner = await requireOwner();
  const r = await checkBillingPayment(owner.id, Number(paymentId));
  if (r.status === "paid") revalidatePath("/dashboard", "layout");
  return r;
}
