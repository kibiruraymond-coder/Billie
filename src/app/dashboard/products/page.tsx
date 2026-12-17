import Link from "next/link";
import { and, eq, isNull, like, or } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBackOffice } from "@/lib/current-shop";
import { formatKes } from "@/lib/money";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { ProductFields } from "@/components/ProductFields";
import { SpreadsheetFileButton } from "@/components/SpreadsheetFileButton";
import { ProductDeleteForm } from "@/components/ProductDelete";
import { findDuplicates } from "@/lib/products";
import { createProduct, importProducts, mergeDuplicatesAction } from "./actions";

export default async function ProductsPage({ searchParams }: PageProps<"/dashboard/products">) {
  const { owner, shop } = await getBackOffice();
  const q = String((await searchParams).q ?? "").trim();
  const rows = await db
    .select({
      id: schema.products.id,
      name: schema.products.name,
      barcode: schema.products.barcode,
      priceCents: schema.products.priceCents,
      costCents: schema.products.costCents,
      active: schema.products.active,
      unit: schema.products.unit,
      category: schema.categories.name,
      quantity: schema.stock.quantity,
    })
    .from(schema.products)
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .leftJoin(schema.stock, and(eq(schema.stock.productId, schema.products.id), eq(schema.stock.shopId, shop.id)))
    .where(
      and(
        eq(schema.products.ownerId, owner.id),
        isNull(schema.products.deletedAt),
        q ? or(like(schema.products.name, `%${q}%`), eq(schema.products.barcode, q)) : undefined,
      ),
    )
    .orderBy(schema.products.name)
    .limit(500);
  const dupGroups = await findDuplicates(owner.id);
  const extraCopies = dupGroups.reduce((n, g) => n + g.length - 1, 0);

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <section className="card overflow-x-auto">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold">Products</h1>
          <form className="ml-auto">
            <input className="input" name="q" defaultValue={q} placeholder="Search name or barcode" />
          </form>
          <a className="btn-secondary" href="/dashboard/products/export" download>Export to Excel</a>
        </div>
        {dupGroups.length > 0 && (
          <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="mb-2">
              {dupGroups.length} product{dupGroups.length === 1 ? " is" : "s are"} listed more than once ({extraCopies} extra
              cop{extraCopies === 1 ? "y" : "ies"}, same name and price). Merging joins each one back into a single product and
              keeps its sales and stock.
            </p>
            <ActionForm action={mergeDuplicatesAction}>
              <SubmitButton pendingText="Merging…">Merge duplicate products</SubmitButton>
            </ActionForm>
          </div>
        )}
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500">No products yet. Add your first one on the right, or paste a list from a spreadsheet.</p>
        ) : (
          <ProductDeleteForm>
          <table className="w-full text-sm">
            <thead className="text-left text-slate-500">
              <tr>
                <th className="w-8 py-2"><span className="sr-only">Tick</span></th>
                <th className="py-2">Name</th>
                <th>Barcode</th>
                <th className="text-right">Price</th>
                <th className="text-right">Margin</th>
                <th className="text-right">In stock</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={`border-t border-slate-100 ${r.active ? "" : "text-slate-400"}`}>
                  <td className="py-2">
                    <input type="checkbox" name="ids" value={r.id} aria-label={`Tick ${r.name}`} />
                  </td>
                  <td className="py-2">
                    <Link className="font-medium text-teal-800 hover:underline" href={`/dashboard/products/${r.id}`}>{r.name}</Link>
                    {r.category && <span className="ml-2 text-xs text-slate-500">{r.category}</span>}
                    {!r.active && <span className="ml-2 text-xs">(hidden)</span>}
                  </td>
                  <td className="font-mono text-xs">{r.barcode}</td>
                  <td className="text-right">{formatKes(r.priceCents)}</td>
                  <td className="text-right">{r.costCents ? formatKes(r.priceCents - r.costCents) : "—"}</td>
                  <td className={`text-right ${Number(r.quantity ?? 0) <= 0 ? "text-red-700" : ""}`}>
                    {Number(r.quantity ?? 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </ProductDeleteForm>
        )}
      </section>

      <aside className="space-y-6">
        <section className="card">
          <h2 className="mb-3 font-semibold">Add a product</h2>
          <ActionForm action={createProduct} resetOnSuccess className="space-y-4">
            <ProductFields withStock />
            <SubmitButton>Add product</SubmitButton>
          </ActionForm>
        </section>
        <section className="card">
          <h2 className="mb-1 font-semibold">Paste from a spreadsheet</h2>
          <p className="mb-3 text-xs text-slate-500">
            One product per line, columns in this order: name, barcode, price, cost, stock, category. Copy straight from Excel,
            or tap + to import a whole Excel or CSV file (columns are matched by their headings).
          </p>
          <ActionForm action={importProducts} resetOnSuccess className="space-y-3">
            <SpreadsheetFileButton />
            <textarea className="input h-32 font-mono text-xs" name="rows" placeholder={"Sugar 1kg, 6161101600014, 180, 160, 24, Groceries"} />
            <SubmitButton pendingText="Importing…">Import</SubmitButton>
          </ActionForm>
        </section>
      </aside>
    </div>
  );
}
