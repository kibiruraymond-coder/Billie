import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireOwner } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { ProductFields } from "@/components/ProductFields";
import { updateProduct } from "../actions";
import { DeleteOneProduct } from "@/components/ProductDelete";

export default async function EditProduct({ params }: PageProps<"/dashboard/products/[id]">) {
  const owner = await requireOwner();
  const id = Number((await params).id);
  const [p] = await db
    .select({ product: schema.products, category: schema.categories.name })
    .from(schema.products)
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .where(and(eq(schema.products.id, id), eq(schema.products.ownerId, owner.id), isNull(schema.products.deletedAt)));
  if (!p) notFound();
  const pr = p.product;

  return (
    <section className="card mx-auto max-w-xl">
      <Link href="/dashboard/products" className="text-sm text-teal-700">← Products</Link>
      <h1 className="mb-4 mt-2 text-xl font-semibold">Edit {pr.name}</h1>
      <ActionForm action={updateProduct} className="space-y-4">
        <input type="hidden" name="id" value={pr.id} />
        <ProductFields
          p={{
            name: pr.name,
            barcode: pr.barcode,
            category: p.category,
            unit: pr.unit,
            price: (pr.priceCents / 100).toString(),
            cost: (pr.costCents / 100).toString(),
            taxType: pr.taxType,
            kraItemClass: pr.kraItemClass,
          }}
        />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={pr.active} /> Show on the till (untick to stop selling it)
        </label>
        <SubmitButton>Save changes</SubmitButton>
      </ActionForm>
      <DeleteOneProduct id={pr.id} name={pr.name} />
    </section>
  );
}
