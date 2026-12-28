import Link from "next/link";
import { getBackOffice } from "@/lib/current-shop";
import { receivableProducts } from "@/lib/stock-products";
import { PurchaseOrderEditor } from "@/components/PurchaseOrderEditor";

export default async function NewOrder() {
  const { owner, shop } = await getBackOffice();
  const products = await receivableProducts(owner.id);
  return (
    <div className="card space-y-4">
      <Link href="/dashboard/stock/orders" className="text-sm text-teal-700">← Purchase orders</Link>
      <h1 className="text-xl font-semibold">New purchase order · {shop.name}</h1>
      <PurchaseOrderEditor products={products} />
    </div>
  );
}
