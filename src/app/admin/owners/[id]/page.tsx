import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { access, describePayment, PLAN_NAMES, PRICE, TRIAL_MONTHS } from "@/lib/billing";
import { accountOf, billingHistory } from "@/lib/billing-store";
import { formatKes } from "@/lib/money";
import { formatShopDate, formatShopTime } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { adminRecordPayment, adminUpdateAccount } from "../../actions";

/** YYYY-MM-DD in Nairobi time, for a date input. */
function dateInput(d: Date) {
  return new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}

export default async function AdminOwner({ params }: PageProps<"/admin/owners/[id]">) {
  const id = Number((await params).id);
  const [owner] = await db.select().from(schema.owners).where(eq(schema.owners.id, id));
  if (!owner) notFound();
  const account = accountOf(owner);
  const a = access(account);
  const [shops, history] = await Promise.all([
    db.select().from(schema.shops).where(eq(schema.shops.ownerId, id)).orderBy(schema.shops.id),
    billingHistory(id, 100),
  ]);

  return (
    <div className="space-y-6">
      <Link href="/admin" className="text-sm text-teal-700">← All accounts</Link>
      <div>
        <h1 className="text-2xl font-semibold">{owner.businessName}</h1>
        <p className="text-sm text-slate-500">
          {owner.name} · {owner.email} · {owner.phone ?? "no phone"} · joined {formatShopDate(owner.createdAt)}
        </p>
      </div>

      <section className="card grid gap-4 sm:grid-cols-4">
        <Info label="Plan" value={PLAN_NAMES[owner.plan]} />
        <Info label="Paid until" value={a.state === "free" ? "Free" : formatShopDate(a.dueAt)} />
        <Info label="Status" value={a.state === "locked" ? "Paused" : a.state === "grace" ? `Overdue, pauses ${formatShopDate(a.lockAt)}` : a.state === "due_soon" ? "Due soon" : a.state === "free" ? "Free" : "Paid"} />
        <Info label="Toward buying" value={`${formatKes(owner.buyCreditCents)} (${owner.trialMonthsPaid}/${TRIAL_MONTHS} months)`} />
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="card">
          <h2 className="mb-3 font-semibold">Record a payment</h2>
          <p className="mb-3 text-sm text-slate-500">For money paid outside the M-Pesa prompt. Time is added the same way as an M-Pesa payment.</p>
          <ActionForm action={adminRecordPayment} className="space-y-3" resetOnSuccess>
            <input type="hidden" name="ownerId" value={owner.id} />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="kind">For</label>
                <select className="input" id="kind" name="kind" defaultValue={owner.plan === "owned" ? "year" : "months"}>
                  <option value="months">Months ({formatKes(PRICE.month)}, or {formatKes(PRICE.trialMonth)} on try before buying)</option>
                  <option value="buy">Buying Billie</option>
                  <option value="year">Yearly fee ({formatKes(PRICE.year)})</option>
                </select>
              </div>
              <div>
                <label className="label" htmlFor="units">How many months / years</label>
                <input className="input" id="units" name="units" type="number" min={1} max={12} defaultValue={1} />
              </div>
              <div>
                <label className="label" htmlFor="amount">Amount received (KES)</label>
                <input className="input" id="amount" name="amount" inputMode="decimal" placeholder="Leave blank for the normal price" />
              </div>
              <div>
                <label className="label" htmlFor="code">M-Pesa code</label>
                <input className="input" id="code" name="code" autoComplete="off" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="note">Note</label>
              <input className="input" id="note" name="note" />
            </div>
            <SubmitButton>Record payment</SubmitButton>
          </ActionForm>
        </section>

        <section className="card">
          <h2 className="mb-3 font-semibold">Change account</h2>
          <p className="mb-3 text-sm text-slate-500">Set the plan or date directly, e.g. to make the pilot shop free or give extra days.</p>
          {/* key: show fresh values after a payment is recorded */}
          <ActionForm key={`${owner.plan}-${owner.paidUntil?.getTime()}-${owner.buyCreditCents}`} action={adminUpdateAccount} className="space-y-3">
            <input type="hidden" name="ownerId" value={owner.id} />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="plan">Plan</label>
                <select className="input" id="plan" name="plan" defaultValue={owner.plan}>
                  {Object.entries(PLAN_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="paidUntil">Paid until</label>
                <input className="input" id="paidUntil" name="paidUntil" type="date" defaultValue={dateInput(a.dueAt)} />
              </div>
              <div>
                <label className="label" htmlFor="trialMonthsPaid">Try-before-buying months paid</label>
                <input className="input" id="trialMonthsPaid" name="trialMonthsPaid" type="number" min={0} max={TRIAL_MONTHS} defaultValue={owner.trialMonthsPaid} />
              </div>
              <div>
                <label className="label" htmlFor="credit">Toward buying (KES)</label>
                <input className="input" id="credit" name="credit" inputMode="decimal" defaultValue={owner.buyCreditCents / 100} />
              </div>
            </div>
            <SubmitButton>Save account</SubmitButton>
          </ActionForm>
        </section>
      </div>

      <section className="card">
        <h2 className="mb-3 font-semibold">Shops</h2>
        <ul className="text-sm">
          {shops.map((s) => <li key={s.id}>{s.name}{s.location ? ` · ${s.location}` : ""}</li>)}
        </ul>
      </section>

      <section className="card overflow-x-auto">
        <h2 className="mb-3 font-semibold">Payments</h2>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">No payments yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr><th className="py-1">Date</th><th>For</th><th>How</th><th>Code</th><th>Status</th><th>Note</th><th className="text-right">Amount</th></tr>
            </thead>
            <tbody>
              {history.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="py-1">{formatShopTime(p.paidAt ?? p.createdAt)}</td>
                  <td>{describePayment(p.kind, p.units)}</td>
                  <td>{p.method === "mpesa" ? `Prompt to ${p.phone}` : `Recorded by ${p.recordedBy}`}</td>
                  <td>{p.mpesaCode ?? "—"}</td>
                  <td>{p.status}{p.status === "failed" && p.resultDesc ? `: ${p.resultDesc}` : ""}</td>
                  <td>{p.note ?? ""}</td>
                  <td className="text-right">{formatKes(p.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-sm text-slate-500">{label}</div>
      <div className="font-semibold">{value}</div>
    </div>
  );
}
