"use server";
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { getOwnedShop, requireWritableOwner } from "@/lib/auth";
import { str, type FormState } from "@/lib/form";

export async function addStaff(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireWritableOwner();
  const name = str(fd, "name");
  const pin = str(fd, "pin");
  const role = str(fd, "role") === "manager" ? "manager" : "cashier";
  const shop = await getOwnedShop(owner.id, Number(fd.get("shopId")));
  if (!name) return { error: "Enter the staff member's name" };
  if (!shop) return { error: "Choose a shop" };
  if (!/^\d{4,6}$/.test(pin)) return { error: "PIN must be 4 to 6 digits" };
  await db.insert(schema.staff).values({
    ownerId: owner.id,
    shopId: shop.id,
    name,
    role,
    pinHash: await bcrypt.hash(pin, 10),
  });
  revalidatePath("/dashboard/staff");
  return { ok: `${name} can now unlock the till at ${shop.name} with their PIN` };
}

export async function setStaffActive(fd: FormData) {
  const owner = await requireWritableOwner();
  await db
    .update(schema.staff)
    .set({ active: fd.get("active") === "1" })
    .where(and(eq(schema.staff.id, Number(fd.get("id"))), eq(schema.staff.ownerId, owner.id)));
  revalidatePath("/dashboard/staff");
}

export async function resetPin(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireWritableOwner();
  const pin = str(fd, "pin");
  if (!/^\d{4,6}$/.test(pin)) return { error: "PIN must be 4 to 6 digits" };
  await db
    .update(schema.staff)
    .set({ pinHash: await bcrypt.hash(pin, 10) })
    .where(and(eq(schema.staff.id, Number(fd.get("id"))), eq(schema.staff.ownerId, owner.id)));
  return { ok: "PIN changed" };
}
