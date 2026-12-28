// Date ranges picked on report pages, in shop (Nairobi) days.
import { startOfShopDay } from "./time";

const DAY = 24 * 60 * 60 * 1000;
export const PRESETS = { today: 0, week: 6, month: 29, quarter: 89 } as const;
export type Preset = keyof typeof PRESETS;

/** YYYY-MM-DD for the shop day containing `d`. */
export function shopDateString(d: Date) {
  return new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10);
}

function parseDay(s: string | undefined | null): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00+03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type DateRange = {
  /** Start of the first day. */
  from: Date;
  /** Start of the day after the last day (exclusive). */
  to: Date;
  fromStr: string;
  toStr: string;
  preset: Preset | null;
  label: string;
};

/**
 * Reads ?from=YYYY-MM-DD&to=YYYY-MM-DD (both days included), or ?range=today|week|month|quarter.
 * Falls back to `fallback`.
 */
export function readRange(params: Record<string, string | string[] | undefined>, fallback: Preset = "today", now = new Date()): DateRange {
  const one = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };
  let from = parseDay(one("from"));
  let to = parseDay(one("to"));
  if (from || to) {
    from ??= to!;
    to ??= from;
    if (to < from) [from, to] = [to, from];
    // Keep reports to at most about 3 years.
    if (to.getTime() - from.getTime() > 1100 * DAY) from = new Date(to.getTime() - 1100 * DAY);
    const toEx = new Date(to.getTime() + DAY);
    const fromStr = shopDateString(from);
    const toStr = shopDateString(to);
    return { from, to: toEx, fromStr, toStr, preset: null, label: fromStr === toStr ? fmt(from) : `${fmt(from)} to ${fmt(to)}` };
  }
  const r = one("range") as Preset;
  const preset: Preset = r in PRESETS ? r : fallback;
  const start = startOfShopDay(now, PRESETS[preset]);
  const end = new Date(startOfShopDay(now).getTime() + DAY);
  const labels = { today: "Today", week: "Last 7 days", month: "Last 30 days", quarter: "Last 90 days" };
  return { from: start, to: end, fromStr: shopDateString(start), toStr: shopDateString(new Date(end.getTime() - DAY)), preset, label: labels[preset] };
}

function fmt(d: Date) {
  return d.toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });
}

/** Query string that keeps the chosen range, for links and downloads. */
export function rangeQuery(r: DateRange) {
  return r.preset ? `range=${r.preset}` : `from=${r.fromStr}&to=${r.toStr}`;
}
