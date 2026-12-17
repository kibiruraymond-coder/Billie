// Billie's own admin: everyone who uses Billie, what they pay and how they're doing.
// The pure helpers (status, search, filters, monthly totals) are kept apart from the
// database loaders so they are easy to test.
import { access, PLAN_NAMES, PRICE, TRIAL_MONTHS, type Access, type Account, type Plan } from "./billing";

export type CustomerStatus = "trying" | "paid" | "due_soon" | "overdue" | "paused" | "paused_by_billie" | "free";

export const STATUS_LABEL: Record<CustomerStatus, string> = {
  trying: "Free week",
  paid: "Paid",
  due_soon: "Due soon",
  overdue: "Overdue",
  paused: "Paused (unpaid)",
  paused_by_billie: "Paused by you",
  free: "Free",
};

export const STATUS_STYLE: Record<CustomerStatus, string> = {
  trying: "bg-sky-100 text-sky-800",
  paid: "bg-teal-100 text-teal-800",
  due_soon: "bg-amber-100 text-amber-900",
  overdue: "bg-red-100 text-red-800",
  paused: "bg-red-700 text-white",
  paused_by_billie: "bg-slate-700 text-white",
  free: "bg-slate-100 text-slate-700",
};

/** Most urgent first, for sorting lists. */
export const STATUS_ORDER: CustomerStatus[] = ["paused", "overdue", "due_soon", "trying", "paid", "paused_by_billie", "free"];

export function customerStatus(plan: Plan, a: Access): CustomerStatus {
  if (a.pausedByBillie) return "paused_by_billie";
  if (a.state === "locked") return "paused";
  if (a.state === "grace") return "overdue";
  if (a.state === "free") return "free";
  // A new account that hasn't paid anything yet is on its free week.
  if (plan === "none") return "trying";
  if (a.state === "due_soon") return "due_soon";
  return "paid";
}

export type Customer = {
  id: number;
  businessName: string;
  name: string;
  email: string;
  phone: string | null;
  plan: Plan;
  planName: string;
  status: CustomerStatus;
  access: Access;
  createdAt: Date;
  buyCreditCents: number;
  trialMonthsPaid: number;
  adminNote: string | null;
  shops: number;
  shopNames: string[];
  totalPaidCents: number;
  lastPaidAt: Date | null;
  sales30: number;
  lastSaleAt: Date | null;
};

export type CustomerInput = Account & {
  id: number;
  businessName: string;
  name: string;
  email: string;
  phone: string | null;
  adminNote: string | null;
};

export function toCustomer(
  o: CustomerInput,
  extra: { shopNames?: string[]; totalPaidCents?: number; lastPaidAt?: Date | null; sales30?: number; lastSaleAt?: Date | null },
  now = new Date(),
): Customer {
  const a = access(o, now);
  return {
    id: o.id,
    businessName: o.businessName,
    name: o.name,
    email: o.email,
    phone: o.phone,
    plan: o.plan,
    planName: PLAN_NAMES[o.plan],
    status: customerStatus(o.plan, a),
    access: a,
    createdAt: o.createdAt,
    buyCreditCents: o.buyCreditCents,
    trialMonthsPaid: o.trialMonthsPaid,
    adminNote: o.adminNote,
    shops: extra.shopNames?.length ?? 0,
    shopNames: extra.shopNames ?? [],
    totalPaidCents: extra.totalPaidCents ?? 0,
    lastPaidAt: extra.lastPaidAt ?? null,
    sales30: extra.sales30 ?? 0,
    lastSaleAt: extra.lastSaleAt ?? null,
  };
}

export type CustomerSort = "urgent" | "newest" | "name" | "paid" | "due";

export function sortCustomers(list: Customer[], sort: string | undefined): Customer[] {
  const l = [...list];
  if (sort === "newest") return l.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  if (sort === "name") return l.sort((a, b) => a.businessName.localeCompare(b.businessName));
  if (sort === "paid") return l.sort((a, b) => b.totalPaidCents - a.totalPaidCents);
  if (sort === "due") return l.sort((a, b) => a.access.dueAt.getTime() - b.access.dueAt.getTime());
  return sortByUrgency(l);
}

export function sortByUrgency(list: Customer[]): Customer[] {
  return [...list].sort(
    (x, y) => STATUS_ORDER.indexOf(x.status) - STATUS_ORDER.indexOf(y.status) || x.access.dueAt.getTime() - y.access.dueAt.getTime(),
  );
}

/** Phone numbers match whether typed 07.., 7.. or 2547... */
function phoneDigits(s: string) {
  const d = s.replace(/\D/g, "");
  if (d.startsWith("254")) return d.slice(3);
  if (d.startsWith("0")) return d.slice(1);
  return d;
}

export type CustomerFilter = { q?: string; plan?: string; status?: string };

export function filterCustomers(list: Customer[], f: CustomerFilter): Customer[] {
  const q = (f.q ?? "").trim().toLowerCase();
  const qPhone = phoneDigits(q);
  return list.filter((c) => {
    if (f.plan && f.plan !== "all" && c.plan !== f.plan) return false;
    if (f.status && f.status !== "all") {
      if (f.status === "needs_attention") {
        if (!["paused", "overdue", "due_soon"].includes(c.status)) return false;
      } else if (f.status === "paused") {
        if (c.status !== "paused" && c.status !== "paused_by_billie") return false;
      } else if (c.status !== f.status) return false;
    }
    if (!q) return true;
    const text = [c.businessName, c.name, c.email, ...c.shopNames].join(" ").toLowerCase();
    if (text.includes(q)) return true;
    return qPhone.length >= 3 && !!c.phone && phoneDigits(c.phone).includes(qPhone);
  });
}

/** Start of a month in Nairobi time, as a UTC Date. monthsAgo 0 = this month. */
export function startOfNairobiMonth(now = new Date(), monthsAgo = 0): Date {
  const local = new Date(now.getTime() + 3 * 3600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - monthsAgo, 1) - 3 * 3600_000);
}

export function monthLabel(start: Date) {
  return start.toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi", month: "short", year: "2-digit" });
}

/** Money received per month for the last `months` months, oldest first. */
export function revenueByMonth(payments: { amountCents: number; paidAt: Date }[], months = 12, now = new Date()) {
  const starts = Array.from({ length: months }, (_, i) => startOfNairobiMonth(now, months - 1 - i));
  const totals = starts.map(() => 0);
  for (const p of payments) {
    for (let i = starts.length - 1; i >= 0; i--) {
      if (p.paidAt >= starts[i]) {
        totals[i] += p.amountCents;
        break;
      }
    }
  }
  return starts.map((s, i) => ({ start: s, label: monthLabel(s), cents: totals[i] }));
}

/** Kenyan number for a wa.me / tel: link, e.g. 0722... -> 254722... */
export function intlPhone(phone: string | null): string | null {
  if (!phone) return null;
  const d = phoneDigits(phone);
  return d.length === 9 ? `254${d}` : null;
}

/** What the next renewal should bring in, or null if nothing is expected (free, or no plan chosen). */
export function nextRenewalCents(c: Pick<Customer, "plan" | "trialMonthsPaid">): number | null {
  if (c.plan === "monthly") return PRICE.month;
  if (c.plan === "try_to_buy") return c.trialMonthsPaid < TRIAL_MONTHS ? PRICE.trialMonth : PRICE.month;
  if (c.plan === "owned") return PRICE.year;
  return null;
}

/** A friendly WhatsApp reminder, ready to send from Kibiru's phone. */
export function reminderText(c: Customer, formatDate: (d: Date) => string, formatMoney: (cents: number) => string): string {
  const amount = nextRenewalCents(c);
  const due = formatDate(c.access.dueAt);
  const what = amount ? `your Billie payment of ${formatMoney(amount)}` : "your Billie plan";
  if (c.status === "paused") return `Hello ${c.name}, Billie is paused for ${c.businessName} because ${what} was due on ${due}. Pay in Billie under Billing and it works again straight away. Thank you!`;
  if (c.status === "overdue") return `Hello ${c.name}, ${what} for ${c.businessName} was due on ${due}. Please pay by ${formatDate(c.access.lockAt)} so your till keeps working. You can pay in Billie under Billing. Thank you!`;
  if (c.status === "trying") return `Hello ${c.name}, thank you for trying Billie at ${c.businessName}! Your free week ends on ${due}. Choose a plan in Billie under Billing to keep selling. Any questions, just reply here.`;
  return `Hello ${c.name}, a reminder that ${what} for ${c.businessName} is due on ${due}. You can pay in Billie under Billing. Thank you!`;
}

export function whatsappLink(c: Customer, text: string): string | null {
  const p = intlPhone(c.phone);
  return p ? `https://wa.me/${p}?text=${encodeURIComponent(text)}` : null;
}

export const PERIODS = {
  this_month: "This month",
  last_month: "Last month",
  last_30: "Last 30 days",
  this_year: "This year",
  all: "All time",
} as const;
export type Period = keyof typeof PERIODS;

export function periodRange(period: string, now = new Date()): { from: Date | null; to: Date | null } {
  if (period === "this_month") return { from: startOfNairobiMonth(now), to: null };
  if (period === "last_month") return { from: startOfNairobiMonth(now, 1), to: startOfNairobiMonth(now) };
  if (period === "last_30") return { from: new Date(now.getTime() - 30 * 86_400_000), to: null };
  if (period === "this_year") {
    const y = new Date(now.getTime() + 3 * 3600_000).getUTCFullYear();
    return { from: new Date(Date.UTC(y, 0, 1) - 3 * 3600_000), to: null };
  }
  return { from: null, to: null };
}

/** Payments whose money arrived (or, if not paid, was asked for) in the range. */
export function inRange<T extends { paidAt: Date | null; createdAt: Date }>(list: T[], r: { from: Date | null; to: Date | null }): T[] {
  return list.filter((p) => {
    const t = p.paidAt ?? p.createdAt;
    return (!r.from || t >= r.from) && (!r.to || t < r.to);
  });
}
