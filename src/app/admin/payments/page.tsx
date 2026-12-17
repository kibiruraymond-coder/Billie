import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { describePayment } from "@/lib/billing";
import { inRange, periodRange, PERIODS } from "@/lib/admin";
import { loadPayments } from "@/lib/admin-store";
import { param } from "@/lib/admin-params";
import { formatKes } from "@/lib/money";
import { formatShopTime } from "@/lib/time";
import { Stat } from "@/components/admin/ui";

export default async function AdminPayments({ searchParams }: PageProps<"/admin/payments">) {
  await requireAdmin();
  const sp = await searchParams;
  const period = param(sp, "period") || "this_month";
  const statusIn = param(sp, "status");
  const status = ["all", "paid", "failed", "pending"].includes(statusIn ?? "") ? statusIn! : "paid";
  const all = await loadPayments(status === "all" ? {} : { status: status as "paid" | "pending" | "failed" });
  const list = inRange(all, periodRange(period));
  const paid = list.filter((p) => p.status === "paid");
  const total = (k?: string) => paid.filter((p) => !k || p.kind === k).reduce((s, p) => s + p.amountCents, 0);
  const qs = new URLSearchParams({ period, status }).toString();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Payments</h1>
        <a href={`/admin/payments/export?${qs}`} className="btn-secondary">Export to Excel</a>
      </div>

      <form className="card flex flex-wrap items-end gap-3" method="get">
        <div>
          <label className="label" htmlFor="period">Period</label>
          <select className="input" id="period" name="period" defaultValue={period}>
            {Object.entries(PERIODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="status">Show</label>
          <select className="input" id="status" name="status" defaultValue={status}>
            <option value="paid">Money received</option>
            <option value="all">Everything, incl. failed prompts</option>
            <option value="failed">Failed or cancelled</option>
            <option value="pending">Waiting for M-Pesa</option>
          </select>
        </div>
        <button className="btn-primary" type="submit">Show</button>
      </form>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <Stat label="Received" value={formatKes(total())} sub={`${paid.length} payments`} tone="teal" />
        <Stat label="Bought Billie" value={formatKes(total("buy"))} sub={`${paid.filter((p) => p.kind === "buy").length} sales`} />
        <Stat label="Monthly plans" value={formatKes(total("months"))} />
        <Stat label="Yearly fees" value={formatKes(total("year"))} />
      </section>

      <section className="card overflow-x-auto">
        {list.length === 0 ? (
          <p className="text-sm text-slate-500">No payments in this period.</p>
        ) : (
          <>
          {/* Phones: one card per payment. */}
          <ul className="text-sm md:hidden">
            {list.map((p) => (
              <li key={p.id} className="border-t border-slate-100 py-3 first:border-0">
                <div className="flex items-baseline justify-between gap-2">
                  <Link className="font-medium text-teal-700 hover:underline" href={`/admin/owners/${p.ownerId}`}>{p.businessName ?? "?"}</Link>
                  <span className="text-base font-semibold">{formatKes(p.amountCents)}</span>
                </div>
                <div className="text-xs text-slate-500">
                  {formatShopTime(p.paidAt ?? p.createdAt)} · {describePayment(p.kind, p.units)}
                  {p.status !== "paid" && <span className={p.status === "failed" ? " text-red-700" : " text-amber-700"}> · {p.status === "failed" && p.resultDesc ? `failed: ${p.resultDesc}` : p.status}</span>}
                </div>
                <div className="text-xs text-slate-500">
                  {p.method === "mpesa" ? `Prompt to ${p.phone}` : `Recorded by ${p.recordedBy}`}{p.mpesaCode && ` · ${p.mpesaCode}`}{p.note && ` · ${p.note}`}
                </div>
              </li>
            ))}
          </ul>
          <table className="hidden w-full text-sm md:table">
            <thead className="text-left text-slate-500">
              <tr><th className="py-1">Date</th><th>Business</th><th>For</th><th>How</th><th>M-Pesa code</th><th>Status</th><th>Note</th><th className="text-right">Amount</th></tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="py-1.5 whitespace-nowrap">{formatShopTime(p.paidAt ?? p.createdAt)}</td>
                  <td><Link className="font-medium text-teal-700 hover:underline" href={`/admin/owners/${p.ownerId}`}>{p.businessName ?? "?"}</Link></td>
                  <td>{describePayment(p.kind, p.units)}</td>
                  <td>{p.method === "mpesa" ? `Prompt to ${p.phone}` : `Recorded by ${p.recordedBy}`}</td>
                  <td>{p.mpesaCode ?? "—"}</td>
                  <td>{p.status === "failed" && p.resultDesc ? `failed: ${p.resultDesc}` : p.status}</td>
                  <td>{p.note ?? ""}</td>
                  <td className="text-right font-medium">{formatKes(p.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </section>
    </div>
  );
}
