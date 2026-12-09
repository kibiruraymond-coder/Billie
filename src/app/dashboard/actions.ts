"use server";
import { redirect } from "next/navigation";
import { getOwnedShop, requireOwner } from "@/lib/auth";
import { setCurrentShop } from "@/lib/current-shop";

export async function switchShop(fd: FormData) {
  const owner = await requireOwner();
  const shopId = Number(fd.get("shopId"));
  if (await getOwnedShop(owner.id, shopId)) await setCurrentShop(shopId);
  redirect(String(fd.get("back") || "/dashboard"));
}
