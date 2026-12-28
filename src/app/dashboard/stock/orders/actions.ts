"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { assertWritable } from "@/lib/auth";
import { getBackOffice } from "@/lib/current-shop";
import { deleteDraftOrder, savePurchaseOrder } from "@/lib/purchasing";
import { SaleError } from "@/lib/sales";

export type OrderInput = {
  id?: number | null;
  supplier: string;
  reference: string;
  note: string;
  lines: { productId: number; quantity: number; unitCostCents: number | null }[];
  receive: boolean;
};

export async function saveOrderAction(input: OrderInput): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const { owner, shop } = await getBackOffice();
  await assertWritable(owner.id);
  try {
    const r = await savePurchaseOrder({
      shopId: shop.id,
      ownerId: owner.id,
      id: input.id ? Number(input.id) : null,
      supplier: String(input.supplier ?? ""),
      reference: String(input.reference ?? ""),
      note: String(input.note ?? ""),
      lines: (input.lines ?? []).slice(0, 300),
      receive: Boolean(input.receive),
      byName: owner.name,
    });
    revalidatePath("/dashboard/stock", "layout");
    revalidatePath("/dashboard/products");
    return { ok: true, id: r.id };
  } catch (e) {
    if (e instanceof SaleError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}

export async function deleteOrderAction(fd: FormData) {
  const { owner, shop } = await getBackOffice();
  await assertWritable(owner.id);
  try {
    await deleteDraftOrder(shop.id, Number(fd.get("id")));
  } catch (e) {
    if (!(e instanceof SaleError)) throw e;
  }
  revalidatePath("/dashboard/stock/orders");
  redirect("/dashboard/stock/orders");
}
