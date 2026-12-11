import Link from "next/link";
import { getBackOffice } from "@/lib/current-shop";
import { formatKes } from "@/lib/money";
import { formatShopTime, startOfShopDay } from "@/lib/time";
import { openShifts, shiftsBetween, type ShiftReport } from "@/lib/shifts";
import { ownerCloseShift } from "./actions";
import { and, eq, gte, isNull, lt } from "drizzle-orm";
import { db, schema } from "@/db";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "2026-12-11" in Nairobi time for a UTC Date at the start of a shop day. */
function dayKey(d: Date) {
  return new Date(d.getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export default async function ShiftsPage({ searchParams }: PageProps<"/dashboard/shifts">) {
  const { shop } = await getBackOffice();
  const today = startOfShopDay();
  const wanted = String((await searchParams).day ?? "");
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(wanted) ? new Date(`${wanted}T00:00:00+03:00`) : null;
  const from = parsed && !Number.isNaN(parsed.getTime()) && parsed <= today ? parsed : today;
  const to = new Date(from.getTime() + DAY_MS);
  const [stillOpen, shifts, unlinked] = await Promise.all([
    openShifts(shop.id),
    shiftsBetween(shop.id, from, to),
    // Money that came straight to the till but was never used for a sale.
    db
      .select()
      .from(schema.mpesaTillPayments)
      .where(
        and(
          eq(schema.mpesaTillPayments.shopId, shop.id),
          isNull(schema.mpesaTillPayments.saleId),
          gte(schema.mpesaTillPayments.createdAt, from),
          lt(schema.mpesaTillPayments.createdAt, to),
        ),
      )
      .orderBy(schema.mpesaTillPayments.createdAt),
  ]);
  const closed = shifts.filter((s) => s.shift.closedAt);
  const totals = closed.reduce(
    (t, s) => ({ sales: t.sales + s.totalCents, diff: t.diff + (s.differenceCents ?? 0) }),
    { sales: 0, diff: 0 },
  );
  const prev = dayKey(new Date(from.getTime() - DAY_MS));
  const next = to <= today ? dayKey(to) : null;

  return (
    <div className="space-y-6">
      <section className="card">
        <h1 className="mb-1 text-xl font-semibold">Tills open now at {shop.name}</h1>
        <p className="mb-3 text-sm text-slate-500">Each cashier opens the till with a cash float and closes it with a cash count.</p>
        {stillOpen.length === 0 ? (
          <p className="text-sm text-slate-500">No till is open.</p>
        ) : (
          <ShiftTable rows={stillOpen} showClose />
        )}
      </section>

      <section className="card">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">End-of-day reports</h2>
          <div className="ml-auto flex items-center gap-1 text-sm">
            <Link className="rounded-lg bg-slate-100 px-3 py-1.5" href={`/dashboard/shifts?day=${prev}`}>← Previous day</Link>
            <form className="flex items-center gap-1">
              <input type="date" name="day" defaultValue={dayKey(from)} max={dayKey(today)} className="rounded border border-slate-300 px-2 py-1" aria-label="Day" />
              <button className="rounded-lg bg-slate-100 px-3 py-1.5" type="submit">Show</button>
            </form>
            {next && <Link className="rounded-lg bg-slate-100 px-3 py-1.5" href={`/dashboard/shifts?day=${next}`}>Next day →</Link>}
          </div>
        </div>
        {shifts.length === 0 ? (
          <p className="text-sm text-slate-500">No tills were opened on this day.</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-slate-600">
              {closed.length} closed shift{closed.length === 1 ? "" : "s"} · {formatKes(totals.sales)} sales ·{" "}
              <DiffText cents={totals.diff} />
            </p>
            <ShiftTable rows={shifts} />
          </>
        )}
      </section>

      {unlinked.length > 0 && (
        <section className="card">
          <h2 className="mb-1 text-lg font-semibold">M-Pesa payments to the till not used for a sale</h2>
          <p className="mb-3 text-sm text-slate-500">
            Customers paid these straight to the till, but no cashier finished a sale with them. Check whether goods left the shop.
          </p>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-slate-100">
              {unlinked.map((p) => (
                <tr key={p.id}>
                  <td className="py-2">{formatShopTime(p.createdAt)}</td>
                  <td className="font-medium">{p.payerName || "Name not given"}</td>
                  <td className="font-mono">{p.transId}</td>
                  <td className="text-right font-semibold">{formatKes(p.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function DiffText({ cents }: { cents: number | null }) {
  if (cents === null) return <span className="text-slate-400">not counted</span>;
  if (cents === 0) return <span className="text-teal-700">balanced</span>;
  return cents < 0 ? (
    <span className="font-semibold text-red-700">{formatKes(-cents)} short</span>
  ) : (
    <span className="font-semibold text-amber-700">{formatKes(cents)} over</span>
  );
}

function ShiftTable({ rows, showClose = false }: { rows: ShiftReport[]; showClose?: boolean }) {
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-slate-500">
        <tr>
          <th className="py-2">Cashier</th>
          <th>Opened</th>
          <th>Closed</th>
          <th className="text-right">Sales</th>
          <th className="text-right">Cash</th>
          <th className="text-right">M-Pesa</th>
          <th className="text-right">Voids</th>
          <th className="text-right">Drawer</th>
          <th />
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => (
          <tr key={r.shift.id}>
            <td className="py-2 font-medium">{r.shift.sellerName}</td>
            <td>{formatShopTime(r.shift.openedAt)}</td>
            <td>{r.shift.closedAt ? formatShopTime(r.shift.closedAt) : <span className="text-teal-700">open</span>}</td>
            <td className="text-right">{formatKes(r.totalCents)} <span className="text-slate-400">({r.salesCount})</span></td>
            <td className="text-right">{formatKes(r.cashCents)}</td>
            <td className="text-right">{formatKes(r.mpesaPromptCents + r.mpesaCodeCents)}</td>
            <td className="text-right">{r.voidCount ? `${r.voidCount} · ${formatKes(r.voidCents)}` : "–"}</td>
            <td className="text-right">{r.shift.closedAt ? <DiffText cents={r.differenceCents} /> : "–"}</td>
            <td className="whitespace-nowrap pl-3 text-right">
              <Link className="text-teal-700" href={`/pos/shift/${r.shift.id}`}>Report</Link>
              {showClose && (
                <form action={ownerCloseShift} className="ml-3 inline">
                  <input type="hidden" name="id" value={r.shift.id} />
                  <button className="text-red-700" type="submit">Close it</button>
                </form>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
