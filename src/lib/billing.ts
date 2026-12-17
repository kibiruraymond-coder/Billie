// What shop owners pay Billie, and whether their account can still be used.
// Pure functions (no database) so the rules are easy to test.

export type Plan = "none" | "monthly" | "try_to_buy" | "owned" | "free";

export type Account = {
  plan: Plan;
  paidUntil: Date | null;
  createdAt: Date;
  trialMonthsPaid: number;
  buyCreditCents: number;
  /** Paused by Billie's admin: read-only whatever has been paid. */
  paused?: boolean;
};

/** Prices in cents (KES). */
export const PRICE = {
  month: 150_000, // monthly subscription
  trialMonth: 100_000, // try-before-buying month
  buy: 3_000_000, // buy Billie outright (includes the first year)
  year: 400_000, // yearly fee once bought
} as const;

export const TRIAL_MONTHS = 3;
/** Days after the due date that Billie keeps working, with a warning. */
export const GRACE_DAYS = 7;
/** Start reminding this many days before the due date. */
export const REMIND_DAYS = 5;

const DAY = 24 * 60 * 60 * 1000;

export const PLAN_NAMES: Record<Plan, string> = {
  none: "No plan chosen",
  monthly: "Monthly subscription",
  try_to_buy: "Try before buying",
  owned: "Bought",
  free: "Free (set by Billie)",
};

export class BillingError extends Error {}

/** Same day of the month, n months later (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(d: Date, n: number): Date {
  const r = new Date(d.getTime());
  const day = r.getUTCDate();
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + n);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r;
}

/** Days a new account can use Billie before the first payment is due. */
export const FREE_DAYS = 7;

/** When the current paid time runs out. New accounts get FREE_DAYS from sign-up. */
export function dueAt(a: Account): Date {
  return a.paidUntil ?? new Date(a.createdAt.getTime() + FREE_DAYS * DAY);
}

export type AccessState = "free" | "active" | "due_soon" | "grace" | "locked";

export type Access = {
  state: AccessState;
  dueAt: Date;
  lockAt: Date;
  /** Whole days until the due date (negative once overdue). */
  daysToDue: number;
  /** Whole days until the account becomes read-only. */
  daysToLock: number;
  /** Sales and changes are allowed. */
  canUse: boolean;
  /** Read-only because Billie's admin paused it, not because of an unpaid bill. */
  pausedByBillie: boolean;
};

export function access(a: Account, now = new Date()): Access {
  const due = dueAt(a);
  const lockAt = new Date(due.getTime() + GRACE_DAYS * DAY);
  const daysToDue = Math.ceil((due.getTime() - now.getTime()) / DAY);
  const daysToLock = Math.ceil((lockAt.getTime() - now.getTime()) / DAY);
  let state: AccessState;
  if (a.paused) state = "locked";
  else if (a.plan === "free") state = "free";
  else if (now >= lockAt) state = "locked";
  else if (now >= due) state = "grace";
  else if (due.getTime() - now.getTime() <= REMIND_DAYS * DAY) state = "due_soon";
  else state = "active";
  return { state, dueAt: due, lockAt, daysToDue, daysToLock, canUse: state !== "locked", pausedByBillie: !!a.paused };
}

export type Purchase = { kind: "months"; count: number } | { kind: "buy" } | { kind: "year"; count: number };

export type Quote = { amountCents: number; lines: { label: string; amountCents: number }[] };

/** Try-before-buying months still left at the lower price. */
export function trialMonthsLeft(a: Account) {
  return a.plan === "try_to_buy" ? Math.max(0, TRIAL_MONTHS - a.trialMonthsPaid) : 0;
}

/** Price of buying Billie outright, after taking off what was paid on try-before-buying months. */
export function buyPrice(a: Account) {
  return Math.max(0, PRICE.buy - a.buyCreditCents);
}

export function quote(a: Account, p: Purchase): Quote {
  if (p.kind === "months") {
    const count = p.count;
    if (!Number.isInteger(count) || count < 1 || count > 12) throw new BillingError("Choose 1 to 12 months");
    if (a.plan !== "monthly" && a.plan !== "try_to_buy") throw new BillingError("Choose the monthly or try-before-buying plan first");
    const cheap = Math.min(count, trialMonthsLeft(a));
    const full = count - cheap;
    const lines: { label: string; amountCents: number }[] = [];
    if (cheap) lines.push({ label: `${cheap} try-before-buying month${cheap > 1 ? "s" : ""}`, amountCents: cheap * PRICE.trialMonth });
    if (full) lines.push({ label: `${full} month${full > 1 ? "s" : ""}`, amountCents: full * PRICE.month });
    return { amountCents: lines.reduce((s, l) => s + l.amountCents, 0), lines };
  }
  if (p.kind === "buy") {
    if (a.plan === "owned") throw new BillingError("Billie is already bought on this account");
    if (a.plan === "free") throw new BillingError("This account is free");
    const lines: { label: string; amountCents: number }[] = [{ label: "Buy Billie (includes the first year)", amountCents: PRICE.buy }];
    if (a.buyCreditCents > 0) lines.push({ label: "Less try-before-buying payments", amountCents: -Math.min(a.buyCreditCents, PRICE.buy) });
    return { amountCents: buyPrice(a), lines };
  }
  const count = p.count;
  if (!Number.isInteger(count) || count < 1 || count > 3) throw new BillingError("Choose 1 to 3 years");
  if (a.plan !== "owned") throw new BillingError("The yearly fee is only for accounts that bought Billie");
  return { amountCents: count * PRICE.year, lines: [{ label: `${count} year${count > 1 ? "s" : ""} of updates and support`, amountCents: count * PRICE.year }] };
}

/**
 * Where new paid time starts. Overdue but still in the grace period: from the old
 * due date (Billie was being used). Already read-only: from now.
 */
function startFrom(a: Account, now: Date) {
  const due = dueAt(a);
  if (due >= now) return due;
  return access(a, now).state === "locked" ? now : due;
}

/** The account after a payment for `p` has been received. */
export function applyPayment(a: Account, p: Purchase, now = new Date()): Account {
  quote(a, p); // same checks
  if (p.kind === "months") {
    const cheap = Math.min(p.count, trialMonthsLeft(a));
    return {
      ...a,
      paidUntil: addMonths(startFrom(a, now), p.count),
      trialMonthsPaid: a.trialMonthsPaid + cheap,
      buyCreditCents: a.buyCreditCents + cheap * PRICE.trialMonth,
    };
  }
  if (p.kind === "buy") {
    // Any paid time left carries over, then a year is added.
    const from = dueAt(a) > now ? dueAt(a) : now;
    return { ...a, plan: "owned", paidUntil: addMonths(from, 12), buyCreditCents: 0 };
  }
  return { ...a, paidUntil: addMonths(startFrom(a, now), 12 * p.count) };
}

/** Plans an owner can pick themselves. Bought and free accounts are changed only by Billie. */
export function canChoosePlan(a: Account, plan: Plan): string | null {
  if (a.plan === "owned") return "Billie is already bought on this account";
  if (a.plan === "free") return "This account is free. Contact Billie to change it.";
  if (plan === "monthly") return null;
  if (plan === "try_to_buy") {
    if (a.trialMonthsPaid >= TRIAL_MONTHS) return `The ${TRIAL_MONTHS} try-before-buying months have been used. The monthly price is KES 1,500.`;
    return null;
  }
  return "Choose monthly or try before buying";
}

export function describePayment(kind: "months" | "buy" | "year", units: number) {
  if (kind === "buy") return "Bought Billie";
  if (kind === "year") return units === 1 ? "1 year" : `${units} years`;
  return units === 1 ? "1 month" : `${units} months`;
}
