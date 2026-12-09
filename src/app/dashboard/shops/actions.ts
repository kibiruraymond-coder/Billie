"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireOwner } from "@/lib/auth";
import { setCurrentShop } from "@/lib/current-shop";
import { str, type FormState } from "@/lib/form";

function fields(fd: FormData) {
  return {
    name: str(fd, "name"),
    location: str(fd, "location") || null,
    phone: str(fd, "phone") || null,
    kraPin: str(fd, "kraPin").toUpperCase() || null,
    receiptFooter: str(fd, "receiptFooter") || null,
  };
}

export async function addShop(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireOwner();
  const f = fields(fd);
  if (!f.name) return { error: "Enter the shop name" };
  const [res] = await db.insert(schema.shops).values({ ownerId: owner.id, ...f });
  await setCurrentShop(res.insertId);
  revalidatePath("/dashboard", "layout");
  return { ok: `${f.name} added. Products are shared across your shops; stock is kept per shop.` };
}

export async function updateShop(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireOwner();
  const f = fields(fd);
  if (!f.name) return { error: "Enter the shop name" };
  if (f.kraPin && !/^[AP]\d{9}[A-Z]$/.test(f.kraPin)) return { error: "KRA PIN looks wrong. It should look like A123456789B." };
  await db
    .update(schema.shops)
    .set(f)
    .where(and(eq(schema.shops.id, Number(fd.get("id"))), eq(schema.shops.ownerId, owner.id)));
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/shops");
}
