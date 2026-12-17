import { requireAdmin } from "@/lib/auth";
import { nextRenewalCents, type Customer } from "@/lib/admin";
import { loadCustomers } from "@/lib/admin-store";
import { formatKes } from "@/lib/money";
import { RenewalTable, Stat } from "@/components/admin/ui";

const DAY = 86_400_000;

export default async function AdminRenewals() {
  await requireAdmin();
  const now = new Date();
  const customers = await loadCustomers(undefined, now);
  const byDue = (a: Customer, b: Customer) => a.access.dueAt.getTime() - b.access.dueAt.getTime();
  const paused = customers.filter((c) => c.status === "paused").sort(byDue);
  const overdue = customers.filter((c) => c.status === "overdue").sort(byDue);
  const soon = (days: number) =>
    customers
      .filter((c) => (c.status === "paid" || c.status === "due_soon") && c.access.dueAt.getTime() <= now.getTime() + days * DAY)
      .sort(byDue);
  const next7 = soon(7);
  const next30 = soon(30).filter((c) => !next7.includes(c));
  const trying = customers.filter((c) => c.status === "trying").sort(byDue);
  const sum = (l: Customer[]) => l.reduce((s, c) => s + (nextRenewalCents(c) ?? 0), 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Renewals</h1>
        <p className="text-sm text-slate-500">
          Who has to pay, and when. Billie reminds owners in the app 5 days before the due date, keeps working for 7 days after it, then pauses.
          The WhatsApp button opens a ready-written reminder on your phone or computer.
        </p>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <Stat label="Overdue" value={String(overdue.length)} sub={formatKes(sum(overdue))} tone="red" />
        <Stat label="Paused (unpaid)" value={String(paused.length)} sub={formatKes(sum(paused))} tone="red" />
        <Stat label="Due in 7 days" value={String(next7.length)} sub={formatKes(sum(next7))} tone="amber" />
        <Stat label="Due in 8 to 30 days" value={String(next30.length)} sub={formatKes(sum(next30))} />
      </section>

      <Block title="Overdue: still working, will pause" list={overdue} />
      <Block title="Paused because unpaid" list={paused} />
      <Block title="Due in the next 7 days" list={next7} />
      <Block title="Due in 8 to 30 days" list={next30} />
      <Block title="On their free week (no plan chosen yet)" list={trying} />
    </div>
  );
}

function Block({ title, list }: { title: string; list: Customer[] }) {
  return (
    <section className="card overflow-x-auto">
      <h2 className="mb-3 font-semibold">{title} <span className="text-sm font-normal text-slate-500">({list.length})</span></h2>
      <RenewalTable list={list} />
    </section>
  );
}
