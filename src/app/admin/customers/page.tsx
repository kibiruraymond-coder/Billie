import { requireAdmin } from "@/lib/auth";
import { filterCustomers, sortCustomers, STATUS_LABEL } from "@/lib/admin";
import { loadCustomers } from "@/lib/admin-store";
import { param } from "@/lib/admin-params";
import { PLAN_NAMES } from "@/lib/billing";
import { formatKes } from "@/lib/money";
import { CustomerTable } from "@/components/admin/ui";

const STATUSES = ["needs_attention", "trying", "paid", "due_soon", "overdue", "paused", "free"] as const;

export default async function AdminCustomers({ searchParams }: PageProps<"/admin/customers">) {
  await requireAdmin();
  const sp = await searchParams;
  const f = { q: param(sp, "q"), plan: param(sp, "plan"), status: param(sp, "status"), sort: param(sp, "sort") };
  const all = await loadCustomers();
  const list = sortCustomers(filterCustomers(all, f), f.sort);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const filtered = !!(f.q || (f.plan && f.plan !== "all") || (f.status && f.status !== "all"));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Customers</h1>
        <a href={`/admin/customers/export${qs ? `?${qs}` : ""}`} className="btn-secondary">Export to Excel</a>
      </div>

      <form className="card grid gap-3 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] sm:items-end" method="get">
        <div>
          <label className="label" htmlFor="q">Search</label>
          <input className="input" id="q" name="q" defaultValue={f.q} placeholder="Business, owner, phone, email or shop" autoFocus />
        </div>
        <div>
          <label className="label" htmlFor="plan">Plan</label>
          <select className="input" id="plan" name="plan" defaultValue={f.plan || "all"}>
            <option value="all">All plans</option>
            {Object.entries(PLAN_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="status">Status</label>
          <select className="input" id="status" name="status" defaultValue={f.status || "all"}>
            <option value="all">Any status</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>{s === "needs_attention" ? "Needs attention" : s === "paused" ? "Paused" : STATUS_LABEL[s]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="sort">Sort</label>
          <select className="input" id="sort" name="sort" defaultValue={f.sort || "urgent"}>
            <option value="urgent">Most urgent first</option>
            <option value="due">Due date</option>
            <option value="newest">Newest first</option>
            <option value="name">Business name</option>
            <option value="paid">Paid the most</option>
          </select>
        </div>
        <button className="btn-primary" type="submit">Show</button>
      </form>

      <p className="text-sm text-slate-500">
        {filtered ? `${list.length} of ${all.length} customers` : `${all.length} customers`} · paid in total {formatKes(list.reduce((s, c) => s + c.totalPaidCents, 0))}
        {filtered && <> · <a href="/admin/customers" className="text-teal-700">Clear filters</a></>}
      </p>

      <section className="card overflow-x-auto">
        <CustomerTable list={list} />
      </section>
    </div>
  );
}
