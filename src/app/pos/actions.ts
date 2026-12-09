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

const LOCKED = { ok: false as const, error: "The till is locked. Enter your PIN again." };

export async function completeCashSale(input: { lines: Lines; cashTenderedCents: number }): Promise<SaleResult> {
  const seller = await getSeller();
  if (!seller) return LOCKED;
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
export async function completeManualMpesaSale(input: { lines: Lines; code: string }): Promise<SaleResult> {
  const seller = await getSeller();
  if (!seller) return LOCKED;
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9]{10}$/.test(code)) return { ok: false, error: "An M-Pesa code has 10 letters and numbers, like TLK2AB3CDE" };
  return run(async () => {
    const r = await createSale(seller, { lines: input.lines, payment: { method: "mpesa", reference: code, manual: true } });
    reportToKra(r.saleId, seller.shopId);
    return { ok: true as const, ...r };
  });
}

export async function startMpesa(input: { lines: Lines; phone: string }) {
  const seller = await getSeller();
  if (!seller) return LOCKED;
  const phone = normaliseKenyanPhone(input.phone);
  if (!phone) return { ok: false as const, error: "Enter a Safaricom number like 0712 345 678" };
  return run(async () => ({ ok: true as const, ...(await startMpesaPayment(seller, input.lines, phone)) }));
}

export async function checkMpesa(requestId: number): Promise<MpesaStatus> {
  const seller = await getSeller();
  if (!seller) return { status: "failed", message: LOCKED.error };
  const r = await checkMpesaPayment(seller, requestId);
  if (r.status === "paid") reportToKra(r.saleId, seller.shopId);
  return r;
}

/** Voids a sale from the till. Needs the owner, or a manager's PIN. */
export async function voidFromTill(input: { saleId: number; reason: string; managerPin?: string }) {
  const seller = await getSeller();
  if (!seller) return LOCKED;
  const reason = input.reason.trim();
  if (reason.length < 3) return { ok: false as const, error: "Say why the sale is being voided" };

  let approver = seller.role === "owner" || seller.role === "manager" ? seller.name : null;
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
    await voidSale(seller.shopId, input.saleId, approver!, `${reason} (asked by ${seller.name})`);
    after(() => submitCreditNoteToEtims(input.saleId));
    return { ok: true as const };
  });
}

/** Sales made while the till was offline, sent when the connection comes back. */
export async function syncOfflineSales(
  sales: { clientId: string; createdAt: string; lines: (Lines[number] & { unitPriceCents: number })[]; payment: { method: "cash"; tenderedCents: number } | { method: "mpesa"; code: string } }[],
) {
  const seller = await getSeller();
  if (!seller) return { ok: false as const, error: LOCKED.error, synced: [] as string[] };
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
            : { method: "mpesa", reference: String(s.payment.code).toUpperCase().slice(0, 20), manual: true },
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
    .where(eq(schema.sales.shopId, seller.shopId))
    .orderBy(desc(schema.sales.id))
    .limit(15);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}
