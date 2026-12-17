import Link from "next/link";
import { STATUS_LABEL, STATUS_STYLE, nextRenewalCents, reminderText, whatsappLink, type Customer, type CustomerStatus } from "@/lib/admin";
import { formatKes } from "@/lib/money";
import { formatShopDate } from "@/lib/time";

export function StatusBadge({ status }: { status: CustomerStatus }) {
  return <span className={`whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[status]}`}>{STATUS_LABEL[status]}</span>;
}

export function Stat({ label, value, sub, href, tone }: { label: string; value: string; sub?: string; href?: string; tone?: "red" | "amber" | "teal" }) {
  const color = tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : tone === "teal" ? "text-teal-700" : "";
  const body = (
    <>
      <div className="text-sm text-slate-500">{label}</div>
      <div className={`text-xl font-semibold sm:text-2xl ${color}`}>{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </>
  );
  return href ? (
    <Link href={href} className="card block transition hover:ring-2 hover:ring-teal-600">{body}</Link>
  ) : (
    <div className="card">{body}</div>
  );
}

/** "in 3 days", "today", "5 days ago" */
export function relDays(days: number) {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

export function dueText(c: Customer) {
  if (c.status === "free") return "—";
  return formatShopDate(c.access.dueAt);
}

export function WhatsAppButton({ c, small }: { c: Customer; small?: boolean }) {
  const link = whatsappLink(c, reminderText(c, formatShopDate, formatKes));
  if (!link) return null;
  return (
    <a
      href={link}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center rounded-lg bg-green-600 font-semibold text-white hover:bg-green-700 ${small ? "px-2 py-1 text-xs" : "px-3 py-2 text-sm"}`}
    >
      WhatsApp reminder
    </a>
  );
}

export function CustomerTable({ list, showActivity = true }: { list: Customer[]; showActivity?: boolean }) {
  if (list.length === 0) return <p className="text-sm text-slate-500">No customers here.</p>;
  return (
    <>
    {/* Phones: one card per customer. */}
    <ul className="text-sm md:hidden">
      {list.map((c) => (
        <li key={c.id} className="border-t border-slate-100 py-3 first:border-0">
          <div className="flex items-start justify-between gap-2">
            <Link className="font-medium text-teal-700 hover:underline" href={`/admin/owners/${c.id}`}>{c.businessName}</Link>
            <StatusBadge status={c.status} />
          </div>
          <div className="text-xs text-slate-500">
            {c.name} · {c.phone ? <a className="underline" href={`tel:${c.phone}`}>{c.phone}</a> : c.email}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-600">
            <span>{c.planName}</span>
            <span>Until {dueText(c)}{c.status !== "free" && c.status !== "paused_by_billie" && ` (${relDays(c.access.daysToDue)})`}</span>
            <span>Paid {formatKes(c.totalPaidCents)}</span>
            {showActivity && <span>{c.sales30} sales in 30 days</span>}
          </div>
        </li>
      ))}
    </ul>
    <table className="hidden w-full text-sm md:table">
      <thead className="text-left text-slate-500">
        <tr>
          <th className="py-1">Business</th>
          <th>Contact</th>
          <th>Plan</th>
          <th>Status</th>
          <th>Paid until</th>
          <th className="text-right">Paid in total</th>
          {showActivity && <th className="text-right">Sales (30 days)</th>}
        </tr>
      </thead>
      <tbody>
        {list.map((c) => (
          <tr key={c.id} className="border-t border-slate-100 align-top">
            <td className="py-2">
              <Link className="font-medium text-teal-700 hover:underline" href={`/admin/owners/${c.id}`}>{c.businessName}</Link>
              <div className="text-xs text-slate-500">{c.shops === 1 ? c.shopNames[0] : `${c.shops} shops`}</div>
            </td>
            <td>
              {c.name}
              <div className="text-xs text-slate-500">{c.phone ?? "no phone"} · {c.email}</div>
            </td>
            <td>{c.planName}</td>
            <td><StatusBadge status={c.status} /></td>
            <td>
              {dueText(c)}
              {c.status !== "free" && c.status !== "paused_by_billie" && <div className="text-xs text-slate-500">{relDays(c.access.daysToDue)}</div>}
            </td>
            <td className="text-right">{formatKes(c.totalPaidCents)}</td>
            {showActivity && (
              <td className="text-right">
                {c.sales30}
                <div className="text-xs text-slate-500">{c.lastSaleAt ? `last ${formatShopDate(c.lastSaleAt)}` : "no sales yet"}</div>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
    </>
  );
}

export function RenewalTable({ list }: { list: Customer[] }) {
  if (list.length === 0) return <p className="text-sm text-slate-500">Nobody here.</p>;
  return (
    <>
    {/* Phones: one card per customer, with the WhatsApp button easy to tap. */}
    <ul className="text-sm md:hidden">
      {list.map((c) => {
        const amount = nextRenewalCents(c);
        return (
          <li key={c.id} className="border-t border-slate-100 py-3 first:border-0">
            <div className="flex items-start justify-between gap-2">
              <Link className="font-medium text-teal-700 hover:underline" href={`/admin/owners/${c.id}`}>{c.businessName}</Link>
              <StatusBadge status={c.status} />
            </div>
            <div className="text-xs text-slate-500">
              {c.name}{c.phone && <> · <a className="underline" href={`tel:${c.phone}`}>{c.phone}</a></>}
            </div>
            <div className="mt-1 text-xs text-slate-600">
              {c.planName} · due {formatShopDate(c.access.dueAt)} ({relDays(c.access.daysToDue)}){amount ? ` · ${formatKes(amount)}` : ""}
            </div>
            <div className="mt-2"><WhatsAppButton c={c} /></div>
          </li>
        );
      })}
    </ul>
    <table className="hidden w-full text-sm md:table">
      <thead className="text-left text-slate-500">
        <tr><th className="py-1">Business</th><th>Phone</th><th>Plan</th><th>Status</th><th>Due</th><th className="text-right">Expected</th><th></th></tr>
      </thead>
      <tbody>
        {list.map((c) => {
          const amount = nextRenewalCents(c);
          return (
            <tr key={c.id} className="border-t border-slate-100">
              <td className="py-2"><Link className="font-medium text-teal-700 hover:underline" href={`/admin/owners/${c.id}`}>{c.businessName}</Link><div className="text-xs text-slate-500">{c.name}</div></td>
              <td>{c.phone ? <a className="hover:underline" href={`tel:${c.phone}`}>{c.phone}</a> : "—"}</td>
              <td>{c.planName}</td>
              <td><StatusBadge status={c.status} /></td>
              <td>{formatShopDate(c.access.dueAt)}<div className="text-xs text-slate-500">{relDays(c.access.daysToDue)}</div></td>
              <td className="text-right">{amount ? formatKes(amount) : "—"}</td>
              <td className="text-right"><WhatsAppButton c={c} small /></td>
            </tr>
          );
        })}
      </tbody>
    </table>
    </>
  );
}
