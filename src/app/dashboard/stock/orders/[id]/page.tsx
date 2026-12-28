import Link from "next/link";
import { notFound } from "next/navigation";
import { getBackOffice } from "@/lib/current-shop";
import { getPurchaseOrder } from "@/lib/purchasing";
import { receivableProducts } from "@/lib/stock-products";
import { formatKes } from "@/lib/money";
import { formatShopTime } from "@/lib/time";
import { PurchaseOrderEditor } from "@/components/PurchaseOrderEditor";
import { deleteOrderAction } from "../actions";

export default async function OrderPage({ params }: PageProps<"/dashboard/stock/orders/[id]">) {
  const { owner, shop } = await getBackOffice();
  const found = await getPurchaseOrder(shop.id, Number((await params).id));
  if (!found) notFound();
  const { order, lines } = found;

  if (order.status === "draft") {
    const products = await receivableProducts(owner.id);
    return (
      <div className="card space-y-4">
        <Link href="/dashboard/stock/orders" className="text-sm text-teal-700">← Purchase orders</Link>
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-xl font-semibold">Purchase order #{order.id}</h1>
          <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Not received yet</span>
          <form action={deleteOrderAction} className="ml-auto">
            <input type="hidden" name="id" value={order.id} />
            <button className="text-sm text-red-700 hover:underline" type="submit">Delete order</button>
          </form>
        </div>
        <PurchaseOrderEditor
          products={products}
          initial={{
            id: order.id,
            supplier: order.supplier ?? "",
            reference: order.reference ?? "",
            note: order.note ?? "",
            lines: lines.map((l) => ({ productId: l.productId, quantity: String(Number(l.quantity)), price: String(l.unitCostCents / 100) })),
          }}
        />
      </div>
    );
  }

  return (
    <div className="card space-y-4">
      <Link href="/dashboard/stock/orders" className="text-sm text-teal-700">← Purchase orders</Link>
      <div>
        <h1 className="text-xl font-semibold">Purchase order #{order.id}</h1>
        <p className="text-sm text-slate-500">
          {[order.supplier, order.reference].filter(Boolean).join(" · ") || "No supplier"} · received {order.receivedAt ? formatShopTime(order.receivedAt) : ""} by {order.receivedBy}
        </p>
        {order.note && <p className="text-sm text-slate-600">{order.note}</p>}
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-slate-500">
          <tr><th className="py-1">Product</th><th className="text-right">Quantity</th><th className="text-right">Buying price</th><th className="text-right">Total</th></tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className="border-t border-slate-100">
              <td className="py-1.5">{l.name}</td>
              <td className="text-right">{Number(l.quantity)}</td>
              <td className="text-right">{formatKes(l.unitCostCents)}</td>
              <td className="text-right">{formatKes(l.lineTotalCents)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-300 font-semibold"><td className="py-2" colSpan={3}>Total</td><td className="text-right">{formatKes(order.totalCents)}</td></tr>
        </tfoot>
      </table>
    </div>
  );
}
