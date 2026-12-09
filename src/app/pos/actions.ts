"use server";
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { getOwnedShop, getSeller, requireOwner } from "@/lib/auth";
import { str, type FormState } from "@/lib/form";
import { clearCookie, getTillSession, setStaffSession, setTillSession } from "@/lib/session";
import { createCashSale, SaleError } from "@/lib/sales";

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

export type SaleResult =
  | { ok: true; saleId: number; receiptNo: number; totalCents: number; changeCents: number }
  | { ok: false; error: string };

export async function completeCashSale(input: {
  lines: { productId: number; quantity: number }[];
  cashTenderedCents: number;
}): Promise<SaleResult> {
  const seller = await getSeller();
  if (!seller) return { ok: false, error: "The till is locked. Enter your PIN again." };
  try {
    const r = await createCashSale(seller, {
      lines: input.lines,
      cashTenderedCents: Math.round(Number(input.cashTenderedCents)),
    });
    return { ok: true, ...r };
  } catch (e) {
    if (e instanceof SaleError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "The sale could not be saved. Check the connection and try again." };
  }
}
