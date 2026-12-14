"use server";
import bcrypt from "bcryptjs";
import { and, desc, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { retryEtims, submitCreditNoteToEtims, submitSaleToEtims } from "@/lib/etims-sync";
import { db, schema } from "@/db";
import { getOwnedShop, getSeller, requireOwner } from "@/lib/auth";
import { str, type FormState } from "@/lib/form";
import { clearCookie, getTillSession, setStaffSession, setTillSession } from "@/lib/session";
import { createSale, SaleError, voidSale } from "@/lib/sales";
import { checkMpesaPayment, startMpesaPayment, type MpesaStatus } from "@/lib/mpesa-payments";
import { normaliseKenyanPhone } from "@/lib/phone";
import { closeShift, openShift } from "@/lib/shifts";
import { saleFromTillPayment, unclaimedTillPayments } from "@/lib/till-payments";
import { lockedMessage } from "@/lib/billing-store";

export async function setupTill(fd: FormData) {
  const owner = await requireOwner();
  const shop = await getOwnedShop(owner.id, Number(fd.get("shopId")));
  if (!shop) return;
  await setTillSession({ shopId: shop.id, ownerId: owner.id });
  await clearCookie("staff");
  redirect("/pos");
}

export async function removeTill() {
  await requireOwner();
  await clearCookie("till");
  await clearCookie("staff");
  redirect("/dashboard");
}

// Simple PIN guessing protection: 5 wrong tries locks that person for 5 minutes.
const attempts = new Map<number, { count: number; until: number }>();

export async function unlockTill(_: FormState, fd: FormData): Promise<FormState> {
  const till = await getTillSession();
  if (!till) redirect("/pos");
  const staffId = Number(fd.get("staffId"));
  const pin = str(fd, "pin");
  const a = attempts.get(staffId);
  if (a && a.until > Date.now()) return { error: "Too many wrong PINs. Try again in a few minutes." };

  const [member] = await db
    .select()
    .from(schema.staff)
    .where(and(eq(schema.staff.id, staffId), eq(schema.staff.shopId, till.shopId), eq(schema.staff.active, true)));
  if (!member || !(await bcrypt.compare(pin, member.pinHash))) {
    const count = (a?.count ?? 0) + 1;
    attempts.set(staffId, { count, until: count >= 5 ? Date.now() + 5 * 60_000 : 0 });
    return { error: "Wrong PIN" };
  }
  attempts.delete(staffId);
  await setStaffSession({ staffId: member.id, shopId: till.shopId });
  redirect("/pos");
}

export async function lockTill() {
  // Locking also signs the owner out on this device, so the next person needs a PIN.
  await clearCookie("staff");
  await clearCookie("owner");
  redirect("/pos");
}

/** Sends the sale to KRA after the till has its answer, then catches up on anything waiting. */
function reportToKra(saleId: number, shopId: number) {
  after(async () => {
    await submitSaleToEtims(saleId);
    await retryEtims(shopId, 5);
  });
}

export type SaleResult =
  | { ok: true; saleId: number; receiptNo: number; totalCents: number; changeCents: number }
  | { ok: false; error: string };

type Lines = { productId: number; quantity: number }[];

async function run<T>(fn: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof SaleError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "Something went wrong. Check the connection and try again." };
  }
}

/** The cash part of a split payment, in whole cents (0 when not split). */
function cashPart(v: unknown) {
  const n = Math.round(Number(v) || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const LOCKED = { ok: false as const, error: "The till is locked. Enter your PIN again." };
const NO_SHIFT = { ok: false as const, error: "Open the till first (reload the page)." };

/** The person at the till, only if they have opened a shift. */
async function sellerWithShift() {
  const seller = await getSeller();
  if (!seller) return { error: LOCKED } as const;
  if (!seller.shiftId) return { error: NO_SHIFT } as const;
  return { seller } as const;
}

/** Start of a shift: the person counts the cash float in the drawer. */
export async function openTill(_: FormState, fd: FormData): Promise<FormState> {
  const seller = await getSeller();
  if (!seller) redirect("/pos");
  const unpaid = await lockedMessage(seller.ownerId);
  if (unpaid) return { error: unpaid };
  const float = Number(str(fd, "float").replace(/,/g, "") || "0");
  if (!Number.isFinite(float) || float < 0) return { error: "Enter the cash in the drawer in shillings (0 if none)" };
  try {
    await openShift({ shopId: seller.shopId, staffId: seller.staffId, sellerName: seller.name, openingFloatCents: Math.round(float * 100) });
  } catch (e) {
    if (e instanceof SaleError) return { error: e.message };
    throw e;
  }
  redirect("/pos");
}

/** End of a shift: the person counts the cash, Billie works out short or over. */
export async function closeTill(input: { countedCashCents: number; note?: string }) {
  const r = await sellerWithShift();
  if (r.error) return r.error;
  const { seller } = r;
  return run(async () => {
    await closeShift({
      shiftId: seller.shiftId!,
      shopId: seller.shopId,
      countedCashCents: Number(input.countedCashCents),
      closedBy: seller.name,
      note: input.note,
    });
    return { ok: true as const, shiftId: seller.shiftId! };
  });
}

export async function completeCashSale(input: { lines: Lines; cashTenderedCents: number }): Promise<SaleResult> {
  const seller = await getSeller();
  if (!seller) return LOCKED;
  if (!seller.shiftId) return NO_SHIFT;
  const unpaid = await lockedMessage(seller.ownerId);
  if (unpaid) return { ok: false as const, error: unpaid };
  return run(async () => {
    const r = await createSale(seller, {
      lines: input.lines,
      payment: { method: "cash", tenderedCents: Math.round(Number(input.cashTenderedCents)) },
    });
    reportToKra(r.saleId, seller.shopId);
    return { ok: true as const, ...r };
  });
}

/** The customer paid to the till/paybill themselves; the cashier types the M-Pesa code. */
export async function completeManualMpesaSale(input: { lines: Lines; code: string; cashCents?: number }): Promise<SaleResult> {
  const seller = await getSeller();
  if (!seller) return LOCKED;
  if (!seller.shiftId) return NO_SHIFT;
  const unpaid = await lockedMessage(seller.ownerId);
  if (unpaid) return { ok: false as const, error: unpaid };
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(code)) return { ok: false, error: "An M-Pesa code has 10 letters and numbers, like TLK2AB3CDE" };
  return run(async () => {
    const r = await createSale(seller, {
      lines: input.lines,
      payment: { method: "mpesa", reference: code, manual: true, cashCents: cashPart(input.cashCents) },
    });
    reportToKra(r.saleId, seller.shopId);
    return { ok: true as const, ...r };
  });
}

export async function startMpesa(input: { lines: Lines; phone: string; cashCents?: number }) {
  const seller = await getSeller();
  if (!seller) return LOCKED;
  if (!seller.shiftId) return NO_SHIFT;
  const unpaid = await lockedMessage(seller.ownerId);
  if (unpaid) return { ok: false as const, error: unpaid };
  const phone = normaliseKenyanPhone(input.phone);
  if (!phone) return { ok: false as const, error: "Enter a Safaricom number like 0712 345 678" };
  return run(async () => ({ ok: true as const, ...(await startMpesaPayment(seller, input.lines, phone, cashPart(input.cashCents))) }));
}

export async function checkMpesa(requestId: number): Promise<MpesaStatus> {
  const seller = await getSeller();
  if (!seller) return { status: "failed", message: LOCKED.error };
  const r = await checkMpesaPayment(seller, requestId);
  if (r.status === "paid") reportToKra(r.saleId, seller.shopId);
  return r;
}

/** The shop lets cashiers void, and the sale is from this cashier's open shift. */
async function cashierMayVoid(seller: NonNullable<Awaited<ReturnType<typeof getSeller>>>, saleId: number) {
  if (!seller.shiftId) return false;
  const [shop] = await db.select({ ok: schema.shops.cashierCanVoid }).from(schema.shops).where(eq(schema.shops.id, seller.shopId));
  if (!shop?.ok) return false;
  const [sale] = await db
    .select({ id: schema.sales.id })
    .from(schema.sales)
    .where(and(eq(schema.sales.id, saleId), eq(schema.sales.shopId, seller.shopId), eq(schema.sales.shiftId, seller.shiftId)));
  return Boolean(sale);
}

/** Payments that came straight to the till and haven't been used for a sale yet. */
export async function tillPayments() {
  const seller = await getSeller();
  if (!seller) return [];
  return unclaimedTillPayments(seller.shopId);
}

/** The customer paid to the till themselves; the cashier picks their payment from the list. */
export async function completeTillPaymentSale(input: { lines: Lines; paymentId: number; cashCents?: number }) {
  const seller = await getSeller();
  if (!seller) return LOCKED;
  if (!seller.shiftId) return NO_SHIFT;
  const unpaid = await lockedMessage(seller.ownerId);
  if (unpaid) return { ok: false as const, error: unpaid };
  return run(async () => {
    const r = await saleFromTillPayment(seller, input.lines, Number(input.paymentId), cashPart(input.cashCents));
    reportToKra(r.saleId, seller.shopId);
    return { ok: true as const, ...r };
  });
}

/** Voids a sale from the till. Needs the owner, a manager, a manager's PIN, or a cashier when the shop allows it. */
export async function voidFromTill(input: { saleId: number; reason: string; managerPin?: string }) {
  const seller = await getSeller();
  if (!seller) return LOCKED;
  const unpaid = await lockedMessage(seller.ownerId);
  if (unpaid) return { ok: false as const, error: unpaid };
  const reason = input.reason.trim();
  if (reason.length < 3) return { ok: false as const, error: "Say why the sale is being voided" };

  let approver = seller.role === "owner" || seller.role === "manager" ? seller.name : null;
  if (!approver && !input.managerPin && (await cashierMayVoid(seller, input.saleId))) approver = seller.name;
  if (!approver) {
    const managers = await db
      .select()
      .from(schema.staff)
      .where(and(eq(schema.staff.shopId, seller.shopId), eq(schema.staff.role, "manager"), eq(schema.staff.active, true)));
    for (const m of managers) {
      if (input.managerPin && (await bcrypt.compare(input.managerPin, m.pinHash))) approver = m.name;
    }
    if (!approver) return { ok: false as const, error: "A manager's PIN is needed to void a sale" };
  }
  return run(async () => {
    await voidSale(seller.shopId, input.saleId, approver!, approver === seller.name ? reason : `${reason} (asked by ${seller.name})`);
    after(() => submitCreditNoteToEtims(input.saleId));
    return { ok: true as const };
  });
}

/** Sales made while the till was offline, sent when the connection comes back. */
export async function syncOfflineSales(
  sales: { clientId: string; createdAt: string; lines: (Lines[number] & { unitPriceCents: number })[]; payment: { method: "cash"; tenderedCents: number } | { method: "mpesa"; code: string; cashCents?: number } }[],
) {
  const seller = await getSeller();
  if (!seller) return { ok: false as const, error: LOCKED.error, synced: [] as string[] };
  if (!seller.shiftId) return { ok: false as const, error: NO_SHIFT.error, synced: [] as string[] };
  const synced: string[] = [];
  const failed: { clientId: string; error: string }[] = [];
  for (const s of sales.slice(0, 200)) {
    const createdAt = new Date(s.createdAt);
    const result = await run(async () => {
      await createSale(seller, {
        lines: s.lines,
        clientId: String(s.clientId).slice(0, 64),
        createdAt: Number.isNaN(createdAt.getTime()) || createdAt > new Date() ? undefined : createdAt,
        priceOverrides: new Map(s.lines.map((l) => [l.productId, Math.round(Number(l.unitPriceCents))])),
        payment:
          s.payment.method === "cash"
            ? { method: "cash", tenderedCents: Math.round(Number(s.payment.tenderedCents)) }
            : {
                method: "mpesa",
                reference: String(s.payment.code).toUpperCase().slice(0, 20),
                manual: true,
                cashCents: cashPart(s.payment.cashCents),
              },
      });
      return { ok: true as const };
    });
    if (result.ok) synced.push(s.clientId);
    else failed.push({ clientId: s.clientId, error: result.error });
  }
  if (synced.length) after(() => retryEtims(seller.shopId, 50));
  return { ok: true as const, synced, failed };
}

export async function recentSales() {
  const seller = await getSeller();
  if (!seller) return [];
  const rows = await db
    .select({
      id: schema.sales.id,
      receiptNo: schema.sales.receiptNo,
      totalCents: schema.sales.totalCents,
      sellerName: schema.sales.sellerName,
      status: schema.sales.status,
      createdAt: schema.sales.createdAt,
    })
    .from(schema.sales)
    .where(
      // Cashiers see only the sales from their own open shift.
      seller.role === "cashier"
        ? and(eq(schema.sales.shopId, seller.shopId), eq(schema.sales.shiftId, seller.shiftId ?? -1))
        : eq(schema.sales.shopId, seller.shopId),
    )
    .orderBy(desc(schema.sales.id))
    .limit(15);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}
