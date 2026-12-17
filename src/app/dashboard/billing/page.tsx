import { requireOwner } from "@/lib/auth";
import { access, buyPrice, describePayment, PLAN_NAMES, PRICE, quote, TRIAL_MONTHS, trialMonthsLeft, type Purchase } from "@/lib/billing";
import { accountOf, billingHistory, platformMpesaConfig } from "@/lib/billing-store";
import { formatKes } from "@/lib/money";
import { formatShopDate, formatShopTime } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { BillingPay, type PayOption } from "@/components/BillingPay";
import { choosePlanAction } from "./actions";

export default async function BillingPage({ searchParams }: PageProps<"/dashboard/billing">) {
  const owner = await requireOwner();
  const locked = (await searchParams).locked === "1";
  const account = accountOf(owner);
  const a = access(account);
  const [history, mpesa] = await Promise.all([billingHistory(owner.id), platformMpesaConfig()]);

  const options: PayOption[] = [];
  const add = (key: string, p: Purchase, label: string, note?: string) => {
    try {
      options.push({ key, label, amount: formatKes(quote(account, p).amountCents), note });
    } catch {
      // not available on this plan
    }
  };
  if (account.plan === "monthly" || account.plan === "try_to_buy") {
    for (const n of [1, 3, 6, 12]) add(`months:${n}`, { kind: "months", count: n }, n === 1 ? "1 month" : `${n} months`);
  }
  if (account.plan !== "owned" && account.plan !== "free") {
    add("buy", { kind: "buy" }, "Buy Billie", `Includes the first year. Then ${formatKes(PRICE.year)} a year.`);
  }
  if (account.plan === "owned") add("year:1", { kind: "year", count: 1 }, "1 year of updates and support");

  const status =
    a.state === "free" ? "Free" :
    a.state === "locked" ? (a.pausedByBillie ? "Paused by Billie" : "Paused (unpaid)") :
    a.state === "grace" ? `Overdue: pay by ${formatShopDate(a.lockAt)}` :
    `Paid until ${formatShopDate(a.dueAt)}`;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Billing</h1>

      {locked && a.state === "locked" && !a.pausedByBillie && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
          Your account is paused because the Billie payment is overdue. You can still look at your records. Pay below and everything works again straight away.
        </p>
      )}

      <section className="card grid gap-4 sm:grid-cols-3">
        <Stat label="Plan" value={PLAN_NAMES[account.plan]} />
        <Stat label="Status" value={status} danger={a.state === "locked" || a.state === "grace"} />
        {account.plan === "try_to_buy" ? (
          <Stat label="Counts toward buying" value={formatKes(account.buyCreditCents)} sub={`${trialMonthsLeft(account)} of ${TRIAL_MONTHS} months left at ${formatKes(PRICE.trialMonth)}`} />
        ) : account.buyCreditCents > 0 ? (
          <Stat label="Counts toward buying" value={formatKes(account.buyCreditCents)} />
        ) : (
          <Stat label={a.state === "grace" || a.state === "locked" ? "Was due" : "Next payment"} value={a.state === "free" ? "None" : formatShopDate(a.dueAt)} />
        )}
      </section>

      {account.plan !== "owned" && account.plan !== "free" && (
        <section className="space-y-3">
          <h2 className="font-semibold">{account.plan === "none" ? "Choose how to pay for Billie" : "Plans"}</h2>
          <div className="grid gap-4 md:grid-cols-3">
            <PlanCard
              title="Monthly"
              price={`${formatKes(PRICE.month)} / month`}
              points={["Pay month by month", "Stop any time"]}
              plan="monthly"
              current={account.plan === "monthly"}
            />
            <PlanCard
              title="Try before buying"
              price={`${formatKes(PRICE.trialMonth)} / month`}
              points={[
                `For the first ${TRIAL_MONTHS} months`,
                `Everything you pay is taken off the ${formatKes(PRICE.buy)} price when you buy`,
                `After ${TRIAL_MONTHS} months it is ${formatKes(PRICE.month)} a month until you buy`,
              ]}
              plan="try_to_buy"
              current={account.plan === "try_to_buy"}
              disabled={account.trialMonthsPaid >= TRIAL_MONTHS && account.plan !== "try_to_buy"}
            />
            <div className="card">
              <h3 className="font-semibold">Buy Billie</h3>
              <p className="mt-1 text-xl font-bold">{formatKes(buyPrice(account))}</p>
              {account.buyCreditCents > 0 && (
                <p className="text-xs text-slate-500">{formatKes(PRICE.buy)} less {formatKes(account.buyCreditCents)} already paid</p>
              )}
              <ul className="mt-2 list-disc pl-5 text-sm text-slate-600">
                <li>Yours to keep, first year included</li>
                <li>Then {formatKes(PRICE.year)} a year for updates, backups and support</li>
              </ul>
              <p className="mt-3 text-sm text-slate-500">Choose &quot;Buy Billie&quot; under Pay below.</p>
            </div>
          </div>
        </section>
      )}

      {options.length > 0 && (
        <section className="card max-w-xl">
          <h2 className="mb-3 font-semibold">Pay</h2>
          <BillingPay options={options} defaultPhone={owner.phone ?? ""} ready={!!mpesa} />
        </section>
      )}

      <section className="card overflow-x-auto">
        <h2 className="mb-3 font-semibold">Payments</h2>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">No payments yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr><th className="py-1">Date</th><th>For</th><th>M-Pesa code</th><th>Status</th><th className="text-right">Amount</th></tr>
            </thead>
            <tbody>
              {history.map((p) => (
                <tr key={p.id} className="border-t border-slate-100">
                  <td className="py-1">{formatShopTime(p.paidAt ?? p.createdAt)}</td>
                  <td>{describePayment(p.kind, p.units)}</td>
                  <td>{p.mpesaCode ?? "—"}</td>
                  <td>{p.status === "paid" ? "Paid" : p.status === "pending" ? "Waiting" : "Failed"}</td>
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

function Stat({ label, value, sub, danger }: { label: string; value: string; sub?: string; danger?: boolean }) {
  return (
    <div>
      <div className="text-sm text-slate-500">{label}</div>
      <div className={`text-lg font-semibold ${danger ? "text-red-700" : ""}`}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

function PlanCard(props: { title: string; price: string; points: string[]; plan: "monthly" | "try_to_buy"; current: boolean; disabled?: boolean }) {
  return (
    <div className={`card ${props.current ? "border-teal-600 ring-2 ring-teal-600/20" : ""}`}>
      <h3 className="font-semibold">{props.title}</h3>
      <p className="mt-1 text-xl font-bold">{props.price}</p>
      <ul className="mt-2 list-disc pl-5 text-sm text-slate-600">
        {props.points.map((p) => <li key={p}>{p}</li>)}
      </ul>
      <div className="mt-3">
        {props.current ? (
          <span className="text-sm font-semibold text-teal-700">Your plan</span>
        ) : props.disabled ? (
          <span className="text-sm text-slate-500">Already used</span>
        ) : (
          <ActionForm action={choosePlanAction}>
            <input type="hidden" name="plan" value={props.plan} />
            <SubmitButton className="btn-secondary">Choose {props.title.toLowerCase()}</SubmitButton>
          </ActionForm>
        )}
      </div>
    </div>
  );
}
