import Link from "next/link";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBackOffice } from "@/lib/current-shop";
import { formatKes } from "@/lib/money";
import { formatShopTime, startOfShopDay } from "@/lib/time";
import { salesSummary } from "@/lib/reports";

const ranges = { today: 0, week: 6, month: 29 } as const;

export default async function SalesPage({ searchParams }: PageProps<"/dashboard/sales">) {
  const { shop } = await getBackOffice();
  const r = String((await searchParams).range ?? "today") as keyof typeof ranges;
  const range = r in ranges ? r : "today";
  const from = startOfShopDay(new Date(), ranges[range]);
  const [rows, summary] = await Promise.all([
    db
      .select()
      .from(schema.sales)
      .where(and(eq(schema.sales.shopId, shop.id), gte(schema.sales.createdAt, from)))
      .orderBy(desc(schema.sales.id))
      .limit(300),
    salesSummary(shop.id, from),
  ]);
  const pays = rows.length
    ? await db.select({ saleId: schema.payments.saleId, method: schema.payments.method }).from(schema.payments).where(inArray(schema.payments.saleId, rows.map((r) => r.id)))
    : [];
  const payBy = new Map<number, string>();
  for (const p of pays) {
    const label = p.method === "mpesa" ? "M-Pesa" : "Cash";
    const had = payBy.get(p.saleId);
    payBy.set(p.saleId, had && had !== label ? "Cash + M-Pesa" : label);
  }

  return (
    <section className="card overflow-x-auto">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Sales at {shop.name}</h1>
        <div className="ml-auto flex gap-1">
          {(["today", "week", "month"] as const).map((k) => (
            <Link
              key={k}
              href={`/dashboard/sales?range=${k}`}
              className={`rounded-lg px-3 py-1.5 text-sm ${range === k ? "bg-teal-700 text-white" : "bg-slate-100"}`}
            >
              {k === "today" ? "Today" : k === "week" ? "Last 7 days" : "Last 30 days"}
            </Link>
          ))}
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <p className="text-sm text-slate-600">
          {summary.count} receipts · {formatKes(summary.totalCents)} sales · {formatKes(summary.profitCents)} profit
        </p>
        <a className="btn-secondary ml-auto" href={`/dashboard/sales/export?range=${range}`}>Download for Excel</a>
      </div>
      <table className="w-full text-sm">
        <thead className="text-left text-slate-500">
          <tr><th className="py-2">Receipt</th><th>Time</th><th>Sold by</th><th>Paid by</th>{shop.etimsEnabled && <th>KRA</th>}<th className="text-right">Total</th></tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className={`border-t border-slate-100 ${s.status === "voided" ? "text-slate-400 line-through" : ""}`}>
              <td className="py-2">
                <Link className="text-teal-800 hover:underline" href={`/pos/receipt/${s.id}`}>#{s.receiptNo}</Link>
              </td>
              <td>{formatShopTime(s.createdAt)}</td>
              <td>{s.sellerName}</td>
              <td>{payBy.get(s.id) ?? "Cash"}</td>
              {shop.etimsEnabled && (
                <td className={s.etimsStatus === "failed" ? "text-red-700" : s.etimsStatus === "pending" ? "text-amber-700" : "text-teal-700"} title={s.etimsError ?? undefined}>
                  {{ none: "", pending: "Waiting", sent: "Sent", failed: "Not sent" }[s.etimsStatus]}
                </td>
              )}
              <td className="text-right">{formatKes(s.totalCents)}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr><td colSpan={6} className="py-6 text-center text-slate-500">No sales in this period.</td></tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
