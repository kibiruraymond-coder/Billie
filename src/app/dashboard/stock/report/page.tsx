import Link from "next/link";
import { getBackOffice } from "@/lib/current-shop";
import { readRange, rangeQuery } from "@/lib/date-range";
import { productDetail, productsSummary, type TimelineEntry } from "@/lib/product-report";
import { formatKes } from "@/lib/money";
import { formatShopTime } from "@/lib/time";
import { DateRangePicker } from "@/components/DateRangePicker";

const qtyFmt = (n: number) => String(Math.round(n * 1000) / 1000);

export default async function ProductsReport({ searchParams }: PageProps<"/dashboard/stock/report">) {
  const { owner, shop } = await getBackOffice();
  const params = await searchParams;
  const range = readRange(params, "month");
  const productId = Number(params.product) || null;
  const group = params.group === "month" ? "month" : "day";
  const q = String(params.q ?? "").trim().toLowerCase();

  if (productId) {
    const d = await productDetail(shop.id, owner.id, productId, range.from, range.to, group);
    if (d) return <Detail d={d} range={range} group={group} />;
  }

  const rows = await productsSummary(shop.id, owner.id, range.from, range.to);
  const shown = q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows;
  const totals = shown.reduce((t, r) => ({ sales: t.sales + r.salesCents, profit: t.profit + r.profitCents, received: t.received + r.receivedCents }), { sales: 0, profit: 0, received: 0 });

  return (
    <section className="card min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/dashboard/stock" className="text-sm text-teal-700">← Stock</Link>
        <h1 className="text-xl font-semibold">Products report · {shop.name}</h1>
        <div className="md:ml-auto"><DateRangePicker path="/dashboard/stock/report" range={range} /></div>
      </div>
      <p className="text-sm text-slate-600">
        <b>{range.label}:</b> {formatKes(totals.sales)} sold · {formatKes(totals.profit)} profit · {formatKes(totals.received)} of stock received. Tap a product for its day-by-day sales and every change.
      </p>
      <form role="search">
        {range.preset ? <input type="hidden" name="range" value={range.preset} /> : <><input type="hidden" name="from" value={range.fromStr} /><input type="hidden" name="to" value={range.toStr} /></>}
        <input className="input" type="search" name="q" defaultValue={q} placeholder="Search product" />
      </form>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="py-1">Product</th><th className="text-right">Sold</th><th className="text-right">Sales</th>
              <th className="hidden text-right md:table-cell">Profit</th><th className="hidden text-right md:table-cell">Received</th><th className="text-right">In stock</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="py-1.5">
                  <Link className="font-medium text-teal-700" href={`/dashboard/stock/report?product=${r.id}&${rangeQuery(range)}`}>{r.name}</Link>
                </td>
                <td className="text-right">{qtyFmt(r.qtySold)}{r.unit !== "piece" ? ` ${r.unit}` : ""}</td>
                <td className="text-right">{formatKes(r.salesCents)}</td>
                <td className="hidden text-right md:table-cell">{formatKes(r.profitCents)}</td>
                <td className="hidden text-right md:table-cell">{r.qtyReceived ? qtyFmt(r.qtyReceived) : "—"}</td>
                <td className={`text-right ${r.stock <= 0 ? "text-red-700" : ""}`}>{qtyFmt(r.stock)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Detail({ d, range, group }: { d: NonNullable<Awaited<ReturnType<typeof productDetail>>>; range: ReturnType<typeof readRange>; group: "day" | "month" }) {
  const p = d.product;
  const unit = p.unit !== "piece" ? ` ${p.unit}` : "";
  const sold = d.rows.reduce((s, r) => s + r.qty, 0);
  const sales = d.rows.reduce((s, r) => s + r.salesCents, 0);
  const profit = d.rows.reduce((s, r) => s + r.profitCents, 0);
  const received = d.timeline.filter((t) => t.kind === "receive").reduce((s, t) => s + (t.change ?? 0), 0);
  const base = `/dashboard/stock/report?product=${p.id}&${rangeQuery(range)}`;
  return (
    <section className="card min-w-0 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/dashboard/stock/report?${rangeQuery(range)}`} className="text-sm text-teal-700">← All products</Link>
        <h1 className="text-xl font-semibold">{p.name}</h1>
        <div className="md:ml-auto"><DateRangePicker path="/dashboard/stock/report" range={range} extra={{ product: String(p.id), group }} /></div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Stat label={`Sold, ${range.label.toLowerCase()}`} value={`${qtyFmt(sold)}${unit}`} />
        <Stat label="Sales" value={formatKes(sales)} />
        <Stat label="Profit" value={formatKes(profit)} />
        <Stat label="Received" value={`${qtyFmt(received)}${unit}`} />
        <Stat label="In stock now" value={`${qtyFmt(d.stock)}${unit}`} />
      </div>
      <p className="text-sm text-slate-500">Selling price {formatKes(p.priceCents)} · buying price {formatKes(p.costCents)}{p.barcode ? ` · barcode ${p.barcode}` : ""}</p>

      <div>
        <div className="mb-2 flex items-center gap-2">
          <h2 className="font-semibold">Sold per {group}</h2>
          <span className="ml-auto flex gap-1 text-sm">
            <Link href={`${base}&group=day`} className={`rounded px-2 py-1 ${group === "day" ? "bg-teal-700 text-white" : "bg-slate-100"}`}>By day</Link>
            <Link href={`${base}&group=month`} className={`rounded px-2 py-1 ${group === "month" ? "bg-teal-700 text-white" : "bg-slate-100"}`}>By month</Link>
          </span>
        </div>
        {d.rows.length === 0 ? (
          <p className="text-sm text-slate-500">None sold in this period.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr><th className="py-1">{group === "day" ? "Day" : "Month"}</th><th className="text-right">Quantity</th><th className="text-right">Receipts</th><th className="text-right">Sales</th><th className="hidden text-right sm:table-cell">Profit</th></tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.period} className="border-t border-slate-100">
                  <td className="py-1">{periodLabel(r.period)}</td>
                  <td className="text-right">{qtyFmt(r.qty)}{unit}</td>
                  <td className="text-right">{r.receipts}</td>
                  <td className="text-right">{formatKes(r.salesCents)}</td>
                  <td className="hidden text-right sm:table-cell">{formatKes(r.profitCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div>
        <h2 className="mb-2 font-semibold">Deliveries, counts and changes</h2>
        {d.timeline.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing was received, counted or changed in this period.</p>
        ) : (
          <ul className="text-sm">
            {d.timeline.map((t, i) => (
              <li key={i} className="flex flex-wrap gap-x-3 border-t border-slate-100 py-1.5">
                <span className="w-32 shrink-0 text-slate-500">{formatShopTime(t.at)}</span>
                <span className="min-w-0 flex-1">{describe(t, unit)}</span>
                <span className="text-slate-500">{t.byName}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function describe(t: TimelineEntry, unit: string) {
  const money = (v?: string | null) => (v ? formatKes(Number(v)) : "—");
  switch (t.kind) {
    case "receive":
      return (
        <>
          <b className="text-teal-700">Received +{qtyFmt(t.change ?? 0)}{unit}</b>
          {t.unitCostCents !== null && t.unitCostCents !== undefined && <> at {formatKes(t.unitCostCents)} each = {formatKes(Math.round((t.change ?? 0) * t.unitCostCents))}</>}
          {t.orderId && <> · <Link className="text-teal-700" href={`/dashboard/stock/orders/${t.orderId}`}>order #{t.orderId}</Link></>}
          {t.note && <span className="text-slate-500"> · {t.note}</span>}
        </>
      );
    case "adjust":
      return <><b className="text-amber-700">Stock count {(t.change ?? 0) >= 0 ? "+" : ""}{qtyFmt(t.change ?? 0)}{unit}</b>{t.note && <span className="text-slate-500"> · {t.note}</span>}</>;
    case "void":
      return <>Voided sale, +{qtyFmt(t.change ?? 0)}{unit} back in stock</>;
    case "price":
      return <>Selling price changed {money(t.oldValue)} → <b>{money(t.newValue)}</b></>;
    case "cost":
      return <>Buying price changed {money(t.oldValue)} → <b>{money(t.newValue)}</b></>;
    case "name":
      return <>Name changed from &quot;{t.oldValue}&quot; to <b>&quot;{t.newValue}&quot;</b></>;
    case "barcode":
      return <>Barcode changed {t.oldValue || "none"} → <b>{t.newValue || "none"}</b></>;
    case "active":
      return <>{t.newValue === "on" ? "Turned back on" : "Turned off (hidden from the till)"}</>;
  }
}

function periodLabel(p: string) {
  const d = new Date(p.length === 7 ? `${p}-01T12:00:00+03:00` : `${p}T12:00:00+03:00`);
  return p.length === 7
    ? d.toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi", month: "long", year: "numeric" })
    : d.toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi", weekday: "short", day: "numeric", month: "short" });
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
    </div>
  );
}
