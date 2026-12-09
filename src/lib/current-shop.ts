import "server-only";
import { cookies } from "next/headers";
import { getOwnerShops, requireOwner } from "./auth";

const COOKIE = "billie_shop";

/** The owner, their shops, and the shop the back office is currently showing. */
export async function getBackOffice() {
  const owner = await requireOwner();
  const shops = await getOwnerShops(owner.id);
  const wanted = Number((await cookies()).get(COOKIE)?.value);
  const shop = shops.find((s) => s.id === wanted) ?? shops[0];
  return { owner, shops, shop };
}

export async function setCurrentShop(shopId: number) {
  (await cookies()).set(COOKIE, String(shopId), { path: "/", sameSite: "lax", maxAge: 365 * 86400 });
}
