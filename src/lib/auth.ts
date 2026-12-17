import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getOpenShift } from "./shifts";
import { getOwnerAccess, isAdminEmail } from "./billing-store";
import { getOwnerSession, getStaffSession, getTillSession } from "./session";

export const getOwner = cache(async () => {
  const s = await getOwnerSession();
  if (!s) return null;
  const [owner] = await db.select().from(schema.owners).where(eq(schema.owners.id, s.ownerId));
  return owner ?? null;
});

/** For back-office pages and actions: the signed-in owner, or send them to log in. */
export async function requireOwner() {
  const owner = await getOwner();
  if (!owner) redirect("/login");
  return owner;
}

/**
 * For back-office actions that change something: an unpaid account past its grace
 * period is read-only, so send the owner to the billing page instead.
 */
export async function requireWritableOwner() {
  const owner = await requireOwner();
  await assertWritable(owner.id);
  return owner;
}

export async function assertWritable(ownerId: number) {
  const a = await getOwnerAccess(ownerId);
  if (a && !a.canUse) redirect("/dashboard/billing?locked=1");
}

/** Billie's own admin (Kibiru). Anyone else gets a 404. */
export async function requireAdmin() {
  const owner = await getOwner();
  if (!owner) redirect("/login?next=/admin");
  if (!isAdminEmail(owner.email)) notFound();
  return owner;
}

export async function getOwnerShops(ownerId: number) {
  return db.select().from(schema.shops).where(eq(schema.shops.ownerId, ownerId)).orderBy(schema.shops.id);
}

/** Returns the shop only if it belongs to the owner. */
export async function getOwnedShop(ownerId: number, shopId: number) {
  const [shop] = await db
    .select()
    .from(schema.shops)
    .where(and(eq(schema.shops.id, shopId), eq(schema.shops.ownerId, ownerId)));
  return shop ?? null;
}

export type Seller = {
  ownerId: number;
  shopId: number;
  staffId: number | null;
  name: string;
  role: "owner" | "manager" | "cashier";
  /** The open shift (till opened with a float). Sales need one. */
  shiftId: number | null;
};

/**
 * Who is selling at this till right now.
 * A device must first be set up as a shop's till. Then either a staff member has
 * unlocked it with their PIN, or the owner is signed in on it.
 */
export const getSeller = cache(async (): Promise<Seller | null> => {
  const person = await getTillPerson();
  if (!person) return null;
  const shift = await getOpenShift({ shopId: person.shopId, staffId: person.staffId });
  return { ...person, shiftId: shift?.id ?? null };
});

/** Who has unlocked this till, whether or not they have opened a shift yet. */
const getTillPerson = cache(async (): Promise<Omit<Seller, "shiftId"> | null> => {
  const till = await getTillSession();
  if (!till) return null;
  const shop = await getOwnedShop(till.ownerId, till.shopId);
  if (!shop) return null;

  const staffSession = await getStaffSession();
  if (staffSession && staffSession.shopId === shop.id) {
    const [member] = await db
      .select()
      .from(schema.staff)
      .where(and(eq(schema.staff.id, staffSession.staffId), eq(schema.staff.shopId, shop.id)));
    if (member && member.active) {
      return { ownerId: shop.ownerId, shopId: shop.id, staffId: member.id, name: member.name, role: member.role };
    }
  }

  const owner = await getOwner();
  if (owner && owner.id === shop.ownerId) {
    return { ownerId: owner.id, shopId: shop.id, staffId: null, name: owner.name, role: "owner" };
  }
  return null;
});
