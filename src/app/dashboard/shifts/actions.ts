"use server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getOwnedShop, requireOwner } from "@/lib/auth";
import { closeShift } from "@/lib/shifts";

/** The owner closes a shift a cashier forgot to close. No cash count is recorded. */
export async function ownerCloseShift(fd: FormData) {
  const owner = await requireOwner();
  const [shift] = await db.select().from(schema.shifts).where(eq(schema.shifts.id, Number(fd.get("id"))));
  if (!shift || !(await getOwnedShop(owner.id, shift.shopId))) return;
  if (!shift.closedAt) {
    await closeShift({ shiftId: shift.id, shopId: shift.shopId, countedCashCents: null, closedBy: owner.name, note: "Closed by the owner without a cash count" });
  }
  revalidatePath("/dashboard/shifts");
}
