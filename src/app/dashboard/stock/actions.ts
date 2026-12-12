"use server";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { assertWritable } from "@/lib/auth";
import { getBackOffice } from "@/lib/current-shop";
import { str, type FormState } from "@/lib/form";
import { changeStock } from "@/lib/sales";

async function ownedProduct(ownerId: number, productId: number) {
  const [p] = await db
    .select({ id: schema.products.id, name: schema.products.name })
    .from(schema.products)
    .where(and(eq(schema.products.id, productId), eq(schema.products.ownerId, ownerId)));
  return p;
}

export async function adjustStock(_: FormState, fd: FormData): Promise<FormState> {
  const { owner, shop } = await getBackOffice();
  await assertWritable(owner.id);
  const product = await ownedProduct(owner.id, Number(fd.get("productId")));
  if (!product) return { error: "Choose a product" };
  const mode = str(fd, "mode");
  const qty = Number(str(fd, "quantity"));
  if (!Number.isFinite(qty)) return { error: "Enter a quantity" };

  if (mode === "receive") {
    if (!(qty > 0)) return { error: "Enter how many arrived" };
    await changeStock({ shopId: shop.id, productId: product.id, change: qty, reason: "receive", note: str(fd, "note") || undefined, byName: owner.name });
    revalidatePath("/dashboard/stock");
    return { ok: `Received ${qty} × ${product.name}` };
  }
  // "count": set stock to what was physically counted
  if (qty < 0) return { error: "A count can't be negative" };
  const [row] = await db
    .select({ quantity: schema.stock.quantity })
    .from(schema.stock)
    .where(and(eq(schema.stock.shopId, shop.id), eq(schema.stock.productId, product.id)));
  const diff = qty - Number(row?.quantity ?? 0);
  await changeStock({ shopId: shop.id, productId: product.id, change: diff, reason: "adjust", note: str(fd, "note") || "Stock count", byName: owner.name });
  revalidatePath("/dashboard/stock");
  return { ok: `${product.name} set to ${qty} (${diff >= 0 ? "+" : ""}${Math.round(diff * 1000) / 1000})` };
}

export async function setLowLevel(fd: FormData) {
  const { owner, shop } = await getBackOffice();
  await assertWritable(owner.id);
  const product = await ownedProduct(owner.id, Number(fd.get("productId")));
  const level = Number(fd.get("level"));
  if (!product || !(level >= 0)) return;
  await db
    .insert(schema.stock)
    .values({ shopId: shop.id, productId: product.id, quantity: 0, lowStockLevel: level })
    .onDuplicateKeyUpdate({ set: { lowStockLevel: level } });
  revalidatePath("/dashboard/stock");
}
