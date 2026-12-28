import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBackOffice } from "@/lib/current-shop";
import { formatKes } from "@/lib/money";
import { formatShopTime } from "@/lib/time";

export default async function OrdersPage() {
  const { shop } = await getBackOffice();
  const orders = await db
    .select()
    .from(schema.purchaseOrders)
    .where(eq(schema.purchaseOrders.shopId, shop.id))
    .orderBy(desc(schema.purchaseOrders.id))
    .limit(100);
  return (
    <div className="card space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/dashboard/stock" className="text-sm text-teal-700">← Stock</Link>
        <h1 className="text-xl font-semibold">Purchase orders · {shop.name}</h1>
        <Link href="/dashboard/stock/orders/new" className="btn-primary ml-auto">+ New purchase order</Link>
      </div>
      {orders.length === 0 ? (
        <p className="text-sm text-slate-500">
          No purchase orders yet. Use one when a delivery has many products: key in every product, quantity and buying price, then receive them all at once.
        </p>
      ) : (
        <ul className="text-sm">
          {orders.map((o) => (
            <li key={o.id} className="border-t border-slate-100">
              <Link href={`/dashboard/stock/orders/${o.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 hover:bg-slate-50">
                <span className="font-medium">#{o.id} {o.supplier ?? "No supplier"}</span>
                {o.reference && <span className="text-slate-500">{o.reference}</span>}
                <span className={`rounded px-2 py-0.5 text-xs font-semibold ${o.status === "received" ? "bg-teal-100 text-teal-800" : "bg-amber-100 text-amber-900"}`}>
                  {o.status === "received" ? "Received" : "Not received yet"}
                </span>
                <span className="text-slate-500">{formatShopTime(o.receivedAt ?? o.createdAt)}</span>
                <span className="ml-auto font-semibold">{formatKes(o.totalCents)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
