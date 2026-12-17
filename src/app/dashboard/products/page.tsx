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
import { FoldOnPhone } from "@/components/FoldOnPhone";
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
    <div className="grid gap-4 md:gap-6 lg:grid-cols-[1fr_360px]">
      <section className="card min-w-0">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold">Products <span className="text-sm font-normal text-slate-500">{rows.length}</span></h1>
          <a className="btn-secondary ml-auto md:order-last md:ml-0" href="/dashboard/products/export" download>Export to Excel</a>
          <form className="w-full md:ml-auto md:w-auto" role="search">
            <input className="input" type="search" name="q" defaultValue={q} placeholder="Search name or barcode" />
          </form>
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
          <p className="text-sm text-slate-500">No products yet. Add your first one with Add product, or paste a list from a spreadsheet.</p>
        ) : (
          <ProductDeleteForm>
            {/* One list for every screen: a table-like grid on computers, two-line cards on phones. */}
            <div className="hidden grid-cols-[2rem_1fr_9rem_6rem_6rem_5rem] gap-x-3 py-2 text-sm font-semibold text-slate-500 md:grid">
              <span><span className="sr-only">Tick</span></span>
              <span>Name</span>
              <span>Barcode</span>
              <span className="text-right">Price</span>
              <span className="text-right">Margin</span>
              <span className="text-right">In stock</span>
            </div>
            <ul className="text-sm">
              {rows.map((r) => {
                const qty = Number(r.quantity ?? 0);
                return (
                  <li
                    key={r.id}
                    className={`grid grid-cols-[1.5rem_1fr_auto] items-center gap-x-3 border-t border-slate-100 py-2.5 md:grid-cols-[2rem_1fr_8rem_5.5rem_5.5rem_4.5rem] md:py-2 ${r.active ? "" : "text-slate-400"}`}
                  >
                    <input type="checkbox" name="ids" value={r.id} aria-label={`Tick ${r.name}`} className="h-5 w-5 md:h-4 md:w-4" />
                    <div className="min-w-0">
                      <Link className="font-medium text-teal-800 hover:underline" href={`/dashboard/products/${r.id}`}>{r.name}</Link>
                      {r.category && <span className="ml-2 text-xs text-slate-500">{r.category}</span>}
                      {!r.active && <span className="ml-2 text-xs">(hidden)</span>}
                      <div className="mt-0.5 text-xs text-slate-500 md:hidden">
                        <b className="text-sm text-slate-900">{formatKes(r.priceCents)}</b>
                        {r.costCents ? <> · margin {formatKes(r.priceCents - r.costCents)}</> : null}
                        {r.barcode && <span className="font-mono"> · {r.barcode}</span>}
                      </div>
                    </div>
                    <span className="hidden truncate font-mono text-xs md:block">{r.barcode}</span>
                    <span className="hidden text-right md:block">{formatKes(r.priceCents)}</span>
                    <span className="hidden text-right md:block">{r.costCents ? formatKes(r.priceCents - r.costCents) : "—"}</span>
                    <span className={`text-right ${qty <= 0 ? "text-red-700" : ""}`}>
                      {qty}
                      <span className="block text-[10px] text-slate-500 md:hidden">in stock</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </ProductDeleteForm>
        )}
      </section>

      {/* On phones these come first, folded into two buttons, instead of under the whole list. */}
      <aside className="order-first grid grid-cols-2 items-start gap-3 lg:order-none lg:block lg:space-y-6">
        <FoldOnPhone title="Add a product" button="+ Add product">
          <ActionForm action={createProduct} resetOnSuccess className="space-y-4">
            <ProductFields withStock />
            <SubmitButton>Add product</SubmitButton>
          </ActionForm>
        </FoldOnPhone>
        <FoldOnPhone title="Paste from a spreadsheet" button="Import list">
          <p className="mb-3 text-xs text-slate-500">
            One product per line, columns in this order: name, barcode, price, cost, stock, category. Copy straight from Excel,
            or tap + to import a whole Excel or CSV file (columns are matched by their headings).
          </p>
          <ActionForm action={importProducts} resetOnSuccess className="space-y-3">
            <SpreadsheetFileButton />
            <textarea className="input h-32 font-mono text-xs" name="rows" placeholder={"Sugar 1kg, 6161101600014, 180, 160, 24, Groceries"} />
            <SubmitButton pendingText="Importing…">Import</SubmitButton>
          </ActionForm>
        </FoldOnPhone>
      </aside>
    </div>
  );
}
