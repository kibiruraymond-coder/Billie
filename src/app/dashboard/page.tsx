import Link from "next/link";
import { getBackOffice } from "@/lib/current-shop";
import { bestSellers, lowStock, salesSummary } from "@/lib/reports";
import { formatKes } from "@/lib/money";
import { startOfShopDay } from "@/lib/time";

export default async function Overview() {
  const { owner, shops, shop } = await getBackOffice();
  const today = startOfShopDay();
  const [summary, week, low, best, perShop] = await Promise.all([
    salesSummary(shop.id, today),
    salesSummary(shop.id, startOfShopDay(new Date(), 6)),
    lowStock(shop.id, owner.id),
    bestSellers(shop.id, today),
    shops.length > 1
      ? Promise.all(shops.map(async (s) => ({ shop: s, summary: await salesSummary(s.id, today) })))
      : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Good to see you, {owner.name.split(" ")[0]}</h1>
        <p className="text-sm text-slate-500">{shop.name} · today</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <Stat label="Sales today" value={formatKes(summary.totalCents)} />
        <Stat label="Profit today" value={formatKes(summary.profitCents)} />
        <Stat label="Receipts today" value={String(summary.count)} />
        <Stat label="Sales, last 7 days" value={formatKes(week.totalCents)} />
      </div>

      {perShop.length > 0 && (
        <section className="card">
          <h2 className="mb-3 font-semibold">All shops today</h2>
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr><th className="py-1">Shop</th><th>Receipts</th><th className="text-right">Sales</th></tr>
            </thead>
            <tbody>
              {perShop.map(({ shop: s, summary: ss }) => (
                <tr key={s.id} className="border-t border-slate-100">
                  <td className="py-2">{s.name}</td>
                  <td>{ss.count}</td>
                  <td className="text-right">{formatKes(ss.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="card">
          <h2 className="mb-3 font-semibold">Best sellers today</h2>
          {best.length === 0 ? (
            <p className="text-sm text-slate-500">No sales yet today. <Link className="text-teal-700 underline" href="/pos">Open the till</Link> to start selling.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {best.map((b) => (
                <li key={b.name} className="flex justify-between">
                  <span>{b.name} <span className="text-slate-500">× {Number(b.quantity)}</span></span>
                  <span>{formatKes(Number(b.totalCents))}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card">
          <h2 className="mb-3 font-semibold">Low stock</h2>
          {low.length === 0 ? (
            <p className="text-sm text-slate-500">Nothing is below its low-stock level.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {low.map((l) => (
                <li key={l.productId} className="flex justify-between">
                  <span>{l.name}</span>
                  <span className={l.quantity <= 0 ? "font-semibold text-red-700" : "text-amber-700"}>
                    {l.quantity} {l.unit === "piece" ? "left" : l.unit}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/dashboard/stock" className="mt-3 inline-block text-sm font-semibold text-teal-700">Manage stock →</Link>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-semibold sm:text-2xl">{value}</div>
    </div>
  );
}
