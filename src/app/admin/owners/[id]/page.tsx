import { requireAdmin } from "@/lib/auth";
import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { buyPrice, describePayment, PLAN_NAMES, PRICE, quote, TRIAL_MONTHS } from "@/lib/billing";
import { accountOf, billingHistory } from "@/lib/billing-store";
import { intlPhone, nextRenewalCents } from "@/lib/admin";
import { loadCustomers } from "@/lib/admin-store";
import { formatKes } from "@/lib/money";
import { formatShopDate, formatShopTime } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { relDays, StatusBadge, WhatsAppButton } from "@/components/admin/ui";
import {
  adminCancelPayment,
  adminExtend,
  adminRecordPayment,
  adminSaveCustomer,
  adminSetFree,
  adminSetPaused,
  adminUpdateAccount,
} from "../../actions";

/** YYYY-MM-DD in Nairobi time, for a date input. */
function dateInput(d: Date) {
  return new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}

export default async function AdminOwner({ params }: PageProps<"/admin/owners/[id]">) {
  await requireAdmin();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [owner] = await db.select().from(schema.owners).where(eq(schema.owners.id, id));
  if (!owner) notFound();
  const account = accountOf(owner);
  const [[c], shops, history] = await Promise.all([
    loadCustomers([id]),
    db.select().from(schema.shops).where(eq(schema.shops.ownerId, id)).orderBy(schema.shops.id),
    billingHistory(id, 200),
  ]);
  const a = c.access;
  const intl = intlPhone(owner.phone);
  const canBuy = owner.plan !== "owned" && owner.plan !== "free";
  const renewal = nextRenewalCents(c);
  let monthPrice: number | null = null;
  try {
    monthPrice = quote(account, { kind: "months", count: 1 }).amountCents;
  } catch {
    // no monthly plan
  }

  const statusLine =
    c.status === "paused_by_billie" ? `Paused by you on ${formatShopDate(owner.pausedAt!)}` :
    c.status === "paused" ? `Paused since ${formatShopDate(a.lockAt)} (unpaid)` :
    c.status === "overdue" ? `Overdue, pauses ${formatShopDate(a.lockAt)}` :
    c.status === "free" ? "Free" :
    c.status === "trying" ? `Free week ends ${formatShopDate(a.dueAt)}` :
    `Paid until ${formatShopDate(a.dueAt)}`;

  return (
    <div className="space-y-6">
      <Link href="/admin/customers" className="text-sm text-teal-700">← All customers</Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold">{owner.businessName}</h1>
            <StatusBadge status={c.status} />
          </div>
          <p className="text-sm text-slate-500">
            {owner.name} · {owner.email} · {owner.phone ?? "no phone"} · joined {formatShopDate(owner.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {owner.phone && <a className="btn-secondary" href={`tel:${owner.phone}`}>Call</a>}
          {intl && <a className="btn-secondary" href={`https://wa.me/${intl}`} target="_blank" rel="noreferrer">WhatsApp</a>}
          <a className="btn-secondary" href={`mailto:${owner.email}`}>Email</a>
          {["overdue", "paused", "due_soon", "trying"].includes(c.status) && <WhatsAppButton c={c} />}
        </div>
      </div>

      <section className="card grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <Info label="Plan" value={PLAN_NAMES[owner.plan]} />
        <Info label="Status" value={statusLine} sub={c.status !== "free" && c.status !== "paused_by_billie" ? relDays(a.daysToDue) : undefined} />
        <Info label="Next payment" value={renewal ? formatKes(renewal) : "—"} />
        <Info label="Paid in total" value={formatKes(c.totalPaidCents)} sub={c.lastPaidAt ? `last ${formatShopDate(c.lastPaidAt)}` : "nothing yet"} />
        <Info label="Toward buying" value={formatKes(owner.buyCreditCents)} sub={`${owner.trialMonthsPaid}/${TRIAL_MONTHS} try months paid`} />
        <Info label="Sales, last 30 days" value={String(c.sales30)} sub={c.lastSaleAt ? `last ${formatShopTime(c.lastSaleAt)}` : "no sales yet"} />
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="card">
          <h2 className="mb-1 font-semibold">Record a payment</h2>
          <p className="mb-3 text-sm text-slate-500">
            For money sent to you outside the M-Pesa prompt (to your till, cash or bank). Billie adds the time and switches the plan the same way as a prompt payment.
            {canBuy && <> Buying Billie now costs <b>{formatKes(buyPrice(account))}</b>{owner.buyCreditCents > 0 ? ` (${formatKes(PRICE.buy)} less ${formatKes(owner.buyCreditCents)} already paid)` : ""} and includes a year.</>}
            {monthPrice !== null && <> One month costs <b>{formatKes(monthPrice)}</b>.</>}
          </p>
          <ActionForm action={adminRecordPayment} className="space-y-3" resetOnSuccess>
            <input type="hidden" name="ownerId" value={owner.id} />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="kind">For</label>
                <select className="input" id="kind" name="kind" defaultValue={owner.plan === "owned" ? "year" : owner.plan === "none" ? "buy" : "months"}>
                  {canBuy && <option value="buy">Buying Billie ({formatKes(buyPrice(account))})</option>}
                  {(owner.plan === "monthly" || owner.plan === "try_to_buy") && <option value="months">Months</option>}
                  {owner.plan === "owned" && <option value="year">Yearly fee ({formatKes(PRICE.year)})</option>}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="units">How many months / years</label>
                <input className="input" id="units" name="units" type="number" min={1} max={12} defaultValue={1} />
              </div>
              <div>
                <label className="label" htmlFor="amount">Amount received (KES)</label>
                <input className="input" id="amount" name="amount" inputMode="decimal" placeholder="Blank = normal price" />
              </div>
              <div>
                <label className="label" htmlFor="code">M-Pesa code</label>
                <input className="input" id="code" name="code" autoComplete="off" placeholder="e.g. SLK4H7XYZ1" />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="note">Note</label>
              <input className="input" id="note" name="note" placeholder="e.g. paid to till, cash at the shop" />
            </div>
            {owner.plan === "none" && (
              <p className="text-xs text-slate-500">This customer hasn&apos;t picked a plan. To record months, first set the plan to Monthly or Try before buying in Change account.</p>
            )}
            {owner.plan === "free" && <p className="text-xs text-slate-500">This account is free, so there is nothing to record. Use &quot;Back to paying&quot; first.</p>}
            <SubmitButton>Record payment</SubmitButton>
          </ActionForm>
        </section>

        <section className="card space-y-5">
          <div>
            <h2 className="mb-1 font-semibold">Give extra time</h2>
            <p className="mb-2 text-sm text-slate-500">Free time with no payment, added to the paid-until date (or to today if that has passed).</p>
            <ActionForm action={adminExtend} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="ownerId" value={owner.id} />
              <select className="input w-auto" name="extend" defaultValue="7:days" aria-label="How long">
                <option value="3:days">3 days</option>
                <option value="7:days">7 days</option>
                <option value="14:days">14 days</option>
                <option value="1:months">1 month</option>
                <option value="3:months">3 months</option>
                <option value="12:months">1 year</option>
              </select>
              <SubmitButton className="btn-secondary">Add time</SubmitButton>
            </ActionForm>
          </div>

          <div>
            <h2 className="mb-1 font-semibold">Pause</h2>
            <p className="mb-2 text-sm text-slate-500">
              {owner.pausedAt
                ? "Paused by you: their shops can look at records but can't sell. Unpause to let them sell again."
                : "Stops their tills and changes straight away, whatever they have paid. They can still see their records."}
            </p>
            <ActionForm action={adminSetPaused}>
              <input type="hidden" name="ownerId" value={owner.id} />
              <input type="hidden" name="pause" value={owner.pausedAt ? "0" : "1"} />
              <SubmitButton className={owner.pausedAt ? "btn-primary" : "btn-danger"}>{owner.pausedAt ? "Unpause account" : "Pause account"}</SubmitButton>
            </ActionForm>
          </div>

          <div>
            <h2 className="mb-1 font-semibold">Free account</h2>
            <p className="mb-2 text-sm text-slate-500">
              {owner.plan === "free" ? "This account doesn't pay. Put it back on the monthly plan with 7 days to pay." : "For the pilot shop, friends or partners: never asked to pay."}
            </p>
            <ActionForm action={adminSetFree}>
              <input type="hidden" name="ownerId" value={owner.id} />
              <input type="hidden" name="free" value={owner.plan === "free" ? "0" : "1"} />
              <SubmitButton className="btn-secondary">{owner.plan === "free" ? "Back to paying" : "Make free"}</SubmitButton>
            </ActionForm>
          </div>
        </section>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="card">
          <h2 className="mb-3 font-semibold">Contact and notes</h2>
          <ActionForm key={`${owner.businessName}-${owner.phone}-${owner.adminNote}`} action={adminSaveCustomer} className="space-y-3">
            <input type="hidden" name="ownerId" value={owner.id} />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="businessName">Business</label>
                <input className="input" id="businessName" name="businessName" defaultValue={owner.businessName} />
              </div>
              <div>
                <label className="label" htmlFor="name">Owner</label>
                <input className="input" id="name" name="name" defaultValue={owner.name} />
              </div>
              <div>
                <label className="label" htmlFor="phone">Phone</label>
                <input className="input" id="phone" name="phone" defaultValue={owner.phone ?? ""} inputMode="tel" />
              </div>
              <div>
                <label className="label">Email (their login)</label>
                <input className="input bg-slate-50" value={owner.email} readOnly />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="adminNote">Your notes (only you see these)</label>
              <textarea className="input min-h-24" id="adminNote" name="adminNote" defaultValue={owner.adminNote ?? ""} placeholder="e.g. Bought on 17 Dec, paid to till. Shop is on Moi Avenue. Wants a second till in March." />
            </div>
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
        </section>

        <section className="card">
          <h2 className="mb-1 font-semibold">Change account</h2>
          <p className="mb-3 text-sm text-slate-500">Set the plan or dates directly, e.g. to fix a mistake. Recording a payment does this for you.</p>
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
        <h2 className="mb-3 font-semibold">Shops ({shops.length})</h2>
        <ul className="space-y-1 text-sm">
          {shops.map((s) => (
            <li key={s.id}>
              <b>{s.name}</b>
              {s.location ? ` · ${s.location}` : ""}
              {s.phone ? ` · ${s.phone}` : ""}
              <span className="text-slate-500">
                {" "}· M-Pesa {s.mpesaEnabled ? (s.mpesaEnv === "production" ? "live" : "sandbox") : "off"} · eTIMS {s.etimsEnabled ? "on" : "off"}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card overflow-x-auto">
        <h2 className="mb-3 font-semibold">Payments</h2>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">No payments yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr><th className="py-1">Date</th><th>For</th><th>How</th><th>Code</th><th>Status</th><th>Note</th><th className="text-right">Amount</th><th></th></tr>
            </thead>
            <tbody>
              {history.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="py-1 whitespace-nowrap">{formatShopTime(p.paidAt ?? p.createdAt)}</td>
                  <td>{describePayment(p.kind, p.units)}</td>
                  <td>{p.method === "mpesa" ? `Prompt to ${p.phone}` : `Recorded by ${p.recordedBy}`}</td>
                  <td>{p.mpesaCode ?? "—"}</td>
                  <td>{p.status}{p.status === "failed" && p.resultDesc ? `: ${p.resultDesc}` : ""}</td>
                  <td>{p.note ?? ""}</td>
                  <td className="text-right">{formatKes(p.amountCents)}</td>
                  <td className="text-right">
                    {p.method === "manual" && p.status === "paid" && (
                      <ActionForm action={adminCancelPayment}>
                        <input type="hidden" name="paymentId" value={p.id} />
                        <SubmitButton className="text-xs text-red-700 hover:underline" pendingText="…">Cancel</SubmitButton>
                      </ActionForm>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Info({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div>
      <div className="text-sm text-slate-500">{label}</div>
      <div className="font-semibold">{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}
