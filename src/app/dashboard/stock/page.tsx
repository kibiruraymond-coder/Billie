import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBackOffice } from "@/lib/current-shop";
import { formatKes } from "@/lib/money";
import { formatShopTime } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { ProductPicker } from "@/components/ProductPicker";
import { FoldOnPhone } from "@/components/FoldOnPhone";
import { adjustStock, setLowLevel } from "./actions";

const reasonLabel = { sale: "Sale", receive: "Received", adjust: "Count", void: "Voided sale" } as const;

export default async function StockPage({ searchParams }: PageProps<"/dashboard/stock">) {
  const { owner, shop } = await getBackOffice();
  const search = String((await searchParams).q ?? "").trim();
  const q = search.toLowerCase();
  const [rows, moves] = await Promise.all([
    db
      .select({
        id: schema.products.id,
        name: schema.products.name,
        barcode: schema.products.barcode,
        unit: schema.products.unit,
        costCents: schema.products.costCents,
        quantity: schema.stock.quantity,
        low: schema.stock.lowStockLevel,
      })
      .from(schema.products)
      .leftJoin(schema.stock, and(eq(schema.stock.productId, schema.products.id), eq(schema.stock.shopId, shop.id)))
      .where(and(eq(schema.products.ownerId, owner.id), eq(schema.products.active, true)))
      .orderBy(schema.products.name),
    db
      .select({ m: schema.stockMovements, name: schema.products.name })
      .from(schema.stockMovements)
      .innerJoin(schema.products, eq(schema.products.id, schema.stockMovements.productId))
      .where(eq(schema.stockMovements.shopId, shop.id))
      .orderBy(desc(schema.stockMovements.id))
      .limit(30),
  ]);
  const shown = q ? rows.filter((r) => r.name.toLowerCase().includes(q) || r.barcode === search) : rows;
  const stockValue = rows.reduce((s, r) => s + Math.max(0, Number(r.quantity ?? 0)) * r.costCents, 0);

  return (
    <div className="grid gap-4 md:gap-6 lg:grid-cols-[1fr_340px]">
      <section className="card min-w-0">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold">Stock at {shop.name}</h1>
          <span className="text-sm text-slate-500">Value at cost: {formatKes(Math.round(stockValue))}</span>
          <form className="mt-2 w-full" role="search">
            <input className="input" type="search" name="q" defaultValue={search} placeholder="Search name or barcode" />
          </form>
        </div>
        <div className="grid grid-cols-[1fr_auto] gap-x-3 py-2 text-sm font-semibold text-slate-500 md:grid-cols-[1fr_6rem_9rem]">
          <span>Product</span>
          <span className="text-right">In stock</span>
          <span className="hidden text-right md:block">Warn at</span>
        </div>
        <ul className="text-sm">
          {shown.map((r) => {
            const qty = Number(r.quantity ?? 0);
            const low = Number(r.low ?? 0);
            return (
              <li key={r.id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 border-t border-slate-100 py-2 md:grid-cols-[1fr_6rem_9rem]">
                <span className="min-w-0">{r.name}</span>
                <span className={`text-right text-base font-semibold md:text-sm md:font-medium ${qty <= 0 ? "text-red-700" : qty <= low ? "text-amber-700" : ""}`}>
                  {qty} {r.unit !== "piece" && <span className="text-xs text-slate-500">{r.unit}</span>}
                </span>
                <form action={setLowLevel} className="col-span-2 flex items-center gap-1 text-xs text-slate-500 md:col-span-1 md:justify-end">
                  <input type="hidden" name="productId" value={r.id} />
                  <span className="md:hidden">Warn me at</span>
                  <input name="level" defaultValue={low} inputMode="decimal" aria-label={`Low stock level for ${r.name}`} className="w-16 rounded border border-slate-300 px-2 py-1 text-right text-sm text-slate-900" />
                  <button className="rounded px-2 py-1 text-xs text-teal-700 hover:bg-teal-50" type="submit">Set</button>
                </form>
              </li>
            );
          })}
          {shown.length === 0 && <li className="border-t border-slate-100 py-6 text-center text-slate-500">No matching products.</li>}
        </ul>
      </section>

      {/* On phones these come first, folded into two buttons, instead of under the whole list. */}
      <aside className="order-first grid grid-cols-2 items-start gap-3 lg:order-none lg:block lg:space-y-6">
        <FoldOnPhone title="Receive or count stock" button="+ Receive stock">
          <ActionForm action={adjustStock} resetOnSuccess className="space-y-3">
            <div>
              <label className="label" htmlFor="productId">Product</label>
              <ProductPicker products={rows.map((r) => ({ id: r.id, name: r.name, barcode: r.barcode }))} />
            </div>
            <fieldset className="flex gap-4 text-sm">
              <label className="flex items-center gap-1"><input type="radio" name="mode" value="receive" defaultChecked /> Delivery arrived</label>
              <label className="flex items-center gap-1"><input type="radio" name="mode" value="count" /> I counted it</label>
            </fieldset>
            <div>
              <label className="label" htmlFor="quantity">Quantity</label>
              <input className="input" id="quantity" name="quantity" inputMode="decimal" required />
            </div>
            <div>
              <label className="label" htmlFor="note">Note (optional)</label>
              <input className="input" id="note" name="note" placeholder="e.g. Supplier invoice 1234" />
            </div>
            <SubmitButton>Save</SubmitButton>
          </ActionForm>
        </FoldOnPhone>
        <FoldOnPhone title="Recent stock changes" button="Recent changes">
          <ul className="space-y-2 text-sm">
            {moves.map(({ m, name }) => (
              <li key={m.id} className="flex justify-between gap-2">
                <span>
                  {name} <span className="text-xs text-slate-500">{reasonLabel[m.reason]} · {m.byName} · {formatShopTime(m.createdAt)}</span>
                </span>
                <span className={m.change < 0 ? "text-red-700" : "text-teal-700"}>{m.change > 0 ? "+" : ""}{m.change}</span>
              </li>
            ))}
            {moves.length === 0 && <li className="text-slate-500">No changes yet.</li>}
          </ul>
        </FoldOnPhone>
      </aside>
    </div>
  );
}
