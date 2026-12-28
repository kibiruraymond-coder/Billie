import Link from "next/link";
import type { DateRange, Preset } from "@/lib/date-range";

/** Today / 7 / 30 days buttons plus From–To dates. A plain GET form, so it works without JavaScript. */
export function DateRangePicker({
  path,
  range,
  presets = ["today", "week", "month"],
  extra = {},
}: {
  path: string;
  range: DateRange;
  presets?: Preset[];
  /** Other query values to keep, e.g. the product being looked at. */
  extra?: Record<string, string>;
}) {
  const labels = { today: "Today", week: "Last 7 days", month: "Last 30 days", quarter: "Last 90 days" };
  const keep = new URLSearchParams(extra).toString();
  return (
    <div className="flex w-full flex-wrap items-end gap-2 md:w-auto">
      <div className="grid flex-1 grid-cols-3 gap-1 text-center md:flex md:flex-none">
        {presets.map((k) => (
          <Link
            key={k}
            href={`${path}?range=${k}${keep ? `&${keep}` : ""}`}
            className={`rounded-lg px-3 py-1.5 text-sm ${range.preset === k ? "bg-teal-700 text-white" : "bg-slate-100"}`}
          >
            {labels[k]}
          </Link>
        ))}
      </div>
      <form action={path} className="flex flex-wrap items-end gap-1 text-sm">
        {Object.entries(extra).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <label className="flex flex-col">
          <span className="text-xs text-slate-500">From</span>
          <input type="date" name="from" defaultValue={range.fromStr} className={`rounded-lg border px-2 py-1 ${range.preset ? "border-slate-300" : "border-teal-600"}`} />
        </label>
        <label className="flex flex-col">
          <span className="text-xs text-slate-500">To</span>
          <input type="date" name="to" defaultValue={range.toStr} className={`rounded-lg border px-2 py-1 ${range.preset ? "border-slate-300" : "border-teal-600"}`} />
        </label>
        <button type="submit" className="btn-secondary py-1.5">Show</button>
      </form>
    </div>
  );
}
