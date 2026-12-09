import { and, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBackOffice } from "@/lib/current-shop";
import { formatKes } from "@/lib/money";
import { formatShopTime } from "@/lib/time";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { adjustStock, setLowLevel } from "./actions";

const reasonLabel = { sale: "Sale", receive: "Received", adjust: "Count", void: "Voided sale" } as const;

export default async function StockPage() {
  const { owner, shop } = await getBackOffice();
  const [rows, moves] = await Promise.all([
    db
      .select({
        id: schema.products.id,
        name: schema.products.name,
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
  const stockValue = rows.reduce((s, r) => s + Math.max(0, Number(r.quantity ?? 0)) * r.costCents, 0);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section className="card overflow-x-auto">
        <div className="mb-4 flex items-baseline justify-between">
          <h1 className="text-xl font-semibold">Stock at {shop.name}</h1>
          <span className="text-sm text-slate-500">Value at cost: {formatKes(Math.round(stockValue))}</span>
        </div>
        <table className="w-full text-sm">
          <thead className="text-left text-slate-500">
            <tr><th className="py-2">Product</th><th className="text-right">In stock</th><th className="text-right">Warn at</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const q = Number(r.quantity ?? 0);
              const low = Number(r.low ?? 0);
              return (
                <tr key={r.id} className="border-t border-slate-100">
                  <td className="py-2">{r.name}</td>
                  <td className={`text-right font-medium ${q <= 0 ? "text-red-700" : q <= low ? "text-amber-700" : ""}`}>
                    {q} {r.unit !== "piece" && <span className="text-xs text-slate-500">{r.unit}</span>}
                  </td>
                  <td className="text-right">
                    <form action={setLowLevel} className="inline-flex gap-1">
                      <input type="hidden" name="productId" value={r.id} />
                      <input name="level" defaultValue={low} inputMode="decimal" aria-label={`Low stock level for ${r.name}`} className="w-16 rounded border border-slate-300 px-2 py-1 text-right" />
                      <button className="rounded px-2 text-xs text-teal-700 hover:bg-teal-50" type="submit">Set</button>
                    </form>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <aside className="space-y-6">
        <section className="card">
          <h2 className="mb-3 font-semibold">Receive or count stock</h2>
          <ActionForm action={adjustStock} resetOnSuccess className="space-y-3">
            <div>
              <label className="label" htmlFor="productId">Product</label>
              <select className="input" id="productId" name="productId" required>
                <option value="">Choose…</option>
                {rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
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
        </section>
        <section className="card">
          <h2 className="mb-3 font-semibold">Recent stock changes</h2>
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
        </section>
      </aside>
    </div>
  );
}
