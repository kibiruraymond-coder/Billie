import Link from "next/link";
import { and, count, eq, gte, sum } from "drizzle-orm";
import { db, schema } from "@/db";
import { access, PLAN_NAMES, type AccessState } from "@/lib/billing";
import { accountOf } from "@/lib/billing-store";
import { formatKes } from "@/lib/money";
import { formatShopDate } from "@/lib/time";

const STATE_LABEL: Record<AccessState, string> = {
  free: "Free",
  active: "Paid",
  due_soon: "Due soon",
  grace: "Overdue",
  locked: "Paused",
};
const STATE_STYLE: Record<AccessState, string> = {
  free: "bg-slate-100 text-slate-700",
  active: "bg-teal-100 text-teal-800",
  due_soon: "bg-amber-100 text-amber-900",
  grace: "bg-red-100 text-red-800",
  locked: "bg-red-700 text-white",
};

export default async function AdminHome() {
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1) - 3 * 3600_000);
  const [owners, shopCounts, [received]] = await Promise.all([
    db.select().from(schema.owners).orderBy(schema.owners.id),
    db.select({ ownerId: schema.shops.ownerId, n: count() }).from(schema.shops).groupBy(schema.shops.ownerId),
    db
      .select({ total: sum(schema.billingPayments.amountCents) })
      .from(schema.billingPayments)
      .where(and(eq(schema.billingPayments.status, "paid"), gte(schema.billingPayments.paidAt, monthStart))),
  ]);
  const shops = new Map(shopCounts.map((s) => [s.ownerId, s.n]));
  const rows = owners.map((o) => ({ o, a: access(accountOf(o)) }));
  const tally = (s: AccessState) => rows.filter((r) => r.a.state === s).length;
  // Most urgent first.
  const order: AccessState[] = ["locked", "grace", "due_soon", "active", "free"];
  rows.sort((x, y) => order.indexOf(x.a.state) - order.indexOf(y.a.state) || x.a.dueAt.getTime() - y.a.dueAt.getTime());

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Accounts</h1>
      <div className="grid gap-4 sm:grid-cols-5">
        <Stat label="Accounts" value={String(owners.length)} />
        <Stat label="Paid" value={String(rows.filter((r) => r.o.plan !== "none" && (r.a.state === "active" || r.a.state === "due_soon")).length)} />
        <Stat label="Overdue" value={String(tally("grace"))} />
        <Stat label="Paused" value={String(tally("locked"))} />
        <Stat label="Received this month" value={formatKes(Number(received?.total ?? 0))} />
      </div>
      <section className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500">
            <tr><th className="py-1">Business</th><th>Owner</th><th>Phone</th><th>Shops</th><th>Plan</th><th>Status</th><th>Due</th></tr>
          </thead>
          <tbody>
            {rows.map(({ o, a }) => (
              <tr key={o.id} className="border-t border-slate-100">
                <td className="py-1.5"><Link className="font-medium text-teal-700" href={`/admin/owners/${o.id}`}>{o.businessName}</Link></td>
                <td>{o.name}<div className="text-xs text-slate-500">{o.email}</div></td>
                <td>{o.phone ?? "—"}</td>
                <td>{shops.get(o.id) ?? 0}</td>
                <td>{PLAN_NAMES[o.plan]}</td>
                <td><span className={`rounded px-2 py-0.5 text-xs font-semibold ${STATE_STYLE[a.state]}`}>{o.plan === "none" && a.canUse && a.state !== "grace" ? "Trying" : STATE_LABEL[a.state]}</span></td>
                <td>{a.state === "free" ? "—" : formatShopDate(a.dueAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="text-xl font-semibold">{value}</div>
    </div>
  );
}
