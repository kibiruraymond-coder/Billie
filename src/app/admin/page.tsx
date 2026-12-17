import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { describePayment } from "@/lib/billing";
import { platformMpesaConfig } from "@/lib/billing-store";
import { nextRenewalCents, revenueByMonth, sortByUrgency, startOfNairobiMonth, type Customer } from "@/lib/admin";
import { loadCustomers, loadPayments, paidAllTime, paidSince } from "@/lib/admin-store";
import { formatKes } from "@/lib/money";
import { formatShopDate, formatShopTime } from "@/lib/time";
import { RenewalTable, Stat, StatusBadge } from "@/components/admin/ui";

const DAY = 86_400_000;

export default async function AdminDashboard() {
  await requireAdmin();
  const now = new Date();
  const thisMonth = startOfNairobiMonth(now);
  const lastMonth = startOfNairobiMonth(now, 1);
  const yearAgo = startOfNairobiMonth(now, 11);
  const yearStart = new Date(Date.UTC(new Date(now.getTime() + 3 * 3600_000).getUTCFullYear(), 0, 1) - 3 * 3600_000);
  const [customers, paid12, allTime, recent, mpesa] = await Promise.all([
    loadCustomers(undefined, now),
    paidSince(yearAgo < yearStart ? yearAgo : yearStart),
    paidAllTime(),
    loadPayments({ limit: 8 }),
    platformMpesaConfig(),
  ]);

  const sumFrom = (from: Date, to?: Date) => paid12.filter((p) => p.paidAt >= from && (!to || p.paidAt < to)).reduce((s, p) => s + p.amountCents, 0);
  const months = revenueByMonth(paid12, 12, now);
  const top = Math.max(1, ...months.map((m) => m.cents));
  const n = (f: (c: Customer) => boolean) => customers.filter(f).length;

  const in30 = now.getTime() + 30 * DAY;
  const upcoming = customers.filter(
    (c) => ["paid", "due_soon"].includes(c.status) && c.access.dueAt.getTime() <= in30 && nextRenewalCents(c) !== null,
  );
  const expected30 = upcoming.reduce((s, c) => s + (nextRenewalCents(c) ?? 0), 0);
  const attention = sortByUrgency(
    customers.filter((c) => ["paused", "overdue", "due_soon"].includes(c.status) || (c.status === "trying" && c.access.daysToDue <= 3)),
  );
  const newest = [...customers].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 5);
  const newThisMonth = n((c) => c.createdAt >= thisMonth);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <div className="flex gap-2">
          <Link href="/admin/customers" className="btn-secondary">Find a customer</Link>
          <a href="/admin/customers/export" className="btn-secondary">Export customers to Excel</a>
        </div>
      </div>

      {!mpesa && (
        <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
          Customers can&apos;t pay from inside Billie yet, so their Billing page says &quot;Contact Billie to pay&quot;.{" "}
          <Link href="/admin/settings" className="font-semibold underline">Add your M-Pesa (Daraja) keys</Link> to switch on the M-Pesa prompt.
          Until then, record money they send you on the customer&apos;s page.
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat label="Received this month" value={formatKes(sumFrom(thisMonth))} tone="teal" href="/admin/payments?period=this_month" />
        <Stat label="Last month" value={formatKes(sumFrom(lastMonth, thisMonth))} href="/admin/payments?period=last_month" />
        <Stat label="This year" value={formatKes(sumFrom(yearStart))} href="/admin/payments?period=this_year" />
        <Stat label="All time" value={formatKes(allTime)} href="/admin/payments?period=all" />
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6">
        <Stat label="Customers" value={String(customers.length)} sub={`${newThisMonth} new this month`} href="/admin/customers" />
        <Stat label="Paid up" value={String(n((c) => c.status === "paid"))} tone="teal" href="/admin/customers?status=paid" />
        <Stat label="On free week" value={String(n((c) => c.status === "trying"))} href="/admin/customers?status=trying" />
        <Stat label="Due soon" value={String(n((c) => c.status === "due_soon"))} tone="amber" href="/admin/customers?status=due_soon" />
        <Stat label="Overdue" value={String(n((c) => c.status === "overdue"))} tone="red" href="/admin/customers?status=overdue" />
        <Stat label="Paused" value={String(n((c) => c.status === "paused" || c.status === "paused_by_billie"))} tone="red" href="/admin/customers?status=paused" />
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="card lg:col-span-2">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-semibold">Money received, last 12 months</h2>
            <span className="text-sm text-slate-500">Expected next 30 days: <b className="text-slate-800">{formatKes(expected30)}</b></span>
          </div>
          <div className="flex h-44 items-end gap-1.5" role="img" aria-label="Money received each month">
            {months.map((m) => (
              <div key={m.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${m.label}: ${formatKes(m.cents)}`}>
                {m.cents > 0 && <span className="text-[10px] text-slate-600">{Math.round(m.cents / 100_000)}k</span>}
                <div className="w-full rounded-t bg-teal-600" style={{ height: `${(m.cents / top) * 80}%`, minHeight: m.cents > 0 ? 2 : 0 }} />
                <span className="text-[10px] text-slate-500">{m.label}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <h2 className="mb-3 font-semibold">Customers by plan</h2>
          <ul className="space-y-2 text-sm">
            {([
              ["owned", "Bought Billie"],
              ["monthly", "Monthly"],
              ["try_to_buy", "Try before buying"],
              ["none", "No plan yet"],
              ["free", "Free"],
            ] as const).map(([plan, label]) => (
              <li key={plan}>
                <Link href={`/admin/customers?plan=${plan}`} className="flex justify-between hover:text-teal-700">
                  <span>{label}</span>
                  <b>{n((c) => c.plan === plan)}</b>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card overflow-x-auto">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="font-semibold">Needs attention</h2>
          <Link href="/admin/renewals" className="text-sm text-teal-700">All renewals →</Link>
        </div>
        <RenewalTable list={attention} />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card overflow-x-auto">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-semibold">Latest payments</h2>
            <Link href="/admin/payments" className="text-sm text-teal-700">All payments →</Link>
          </div>
          {recent.length === 0 ? (
            <p className="text-sm text-slate-500">No payments yet.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {recent.map((p) => (
                  <tr key={p.id} className="border-t border-slate-100 first:border-0">
                    <td className="py-1.5">
                      <Link href={`/admin/owners/${p.ownerId}`} className="font-medium text-teal-700 hover:underline">{p.businessName ?? "?"}</Link>
                      <div className="text-xs text-slate-500">{formatShopTime(p.paidAt ?? p.createdAt)} · {describePayment(p.kind, p.units)}</div>
                    </td>
                    <td className="text-xs">{p.status === "paid" ? "" : p.status}</td>
                    <td className="text-right font-medium">{formatKes(p.amountCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="card overflow-x-auto">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="font-semibold">Newest sign-ups</h2>
            <Link href="/admin/customers?sort=newest" className="text-sm text-teal-700">All customers →</Link>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {newest.map((c) => (
                <tr key={c.id} className="border-t border-slate-100 first:border-0">
                  <td className="py-1.5">
                    <Link href={`/admin/owners/${c.id}`} className="font-medium text-teal-700 hover:underline">{c.businessName}</Link>
                    <div className="text-xs text-slate-500">{c.name} · {c.phone ?? c.email}</div>
                  </td>
                  <td className="text-xs text-slate-500">{formatShopDate(c.createdAt)}</td>
                  <td className="text-right"><StatusBadge status={c.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
