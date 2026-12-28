"use server";
import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { assertWritable, requireWritableOwner } from "@/lib/auth";
import { logProductChanges } from "@/lib/purchasing";
import { getBackOffice } from "@/lib/current-shop";
import { str, type FormState } from "@/lib/form";
import { toCents } from "@/lib/money";
import { changeStock } from "@/lib/sales";
import { deleteProducts, mergeDuplicates } from "@/lib/products";
import { matchImportRow } from "@/lib/product-match";

const productSchema = z.object({
  name: z.string().min(1, "Enter the product name").max(160),
  barcode: z.string().max(64).optional(),
  category: z.string().max(80).optional(),
  unit: z.enum(["piece", "kg", "litre", "pack"]),
  priceCents: z.number().int("Enter a valid price").positive("Price must be more than 0"),
  costCents: z.number().int("Enter a valid cost").min(0),
  taxType: z.enum(["vat16", "zero", "exempt"]),
  kraItemClass: z.string().regex(/^\d{10}$/, "The KRA item class code has 10 digits").optional(),
});

function readProduct(fd: FormData) {
  return productSchema.safeParse({
    name: str(fd, "name"),
    barcode: str(fd, "barcode") || undefined,
    category: str(fd, "category") || undefined,
    unit: str(fd, "unit") || "piece",
    priceCents: toCents(str(fd, "price")),
    costCents: str(fd, "cost") ? toCents(str(fd, "cost")) : 0,
    taxType: str(fd, "taxType") || "vat16",
    kraItemClass: str(fd, "kraItemClass") || undefined,
  });
}

async function categoryId(ownerId: number, name?: string) {
  if (!name) return null;
  await db.insert(schema.categories).values({ ownerId, name }).onDuplicateKeyUpdate({ set: { name } });
  const [c] = await db
    .select({ id: schema.categories.id })
    .from(schema.categories)
    .where(and(eq(schema.categories.ownerId, ownerId), eq(schema.categories.name, name)));
  return c.id;
}

async function barcodeTaken(ownerId: number, barcode: string | undefined, exceptId?: number) {
  if (!barcode) return false;
  const [p] = await db
    .select({ id: schema.products.id })
    .from(schema.products)
    .where(and(eq(schema.products.ownerId, ownerId), eq(schema.products.barcode, barcode)));
  return !!p && p.id !== exceptId;
}

export async function createProduct(_: FormState, fd: FormData): Promise<FormState> {
  const { owner, shop } = await getBackOffice();
  await assertWritable(owner.id);
  const parsed = readProduct(fd);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (await barcodeTaken(owner.id, d.barcode)) return { error: "Another product already has this barcode" };

  const [res] = await db.insert(schema.products).values({
    ownerId: owner.id,
    name: d.name,
    barcode: d.barcode ?? null,
    categoryId: await categoryId(owner.id, d.category),
    unit: d.unit,
    priceCents: d.priceCents,
    costCents: d.costCents,
    taxType: d.taxType,
    kraItemClass: d.kraItemClass ?? null,
  });

  const opening = Number(str(fd, "openingStock") || 0);
  const low = Number(str(fd, "lowStockLevel") || 0);
  await db
    .insert(schema.stock)
    .values({ shopId: shop.id, productId: res.insertId, quantity: 0, lowStockLevel: low > 0 ? low : 0 });
  if (opening > 0) {
    await changeStock({
      shopId: shop.id,
      productId: res.insertId,
      change: opening,
      reason: "receive",
      note: "Opening stock",
      byName: owner.name,
    });
  }
  revalidatePath("/dashboard/products");
  return { ok: `${d.name} added` };
}

export async function updateProduct(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireWritableOwner();
  const id = Number(fd.get("id"));
  const parsed = readProduct(fd);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  if (await barcodeTaken(owner.id, d.barcode, id)) return { error: "Another product already has this barcode" };
  const [before] = await db.select().from(schema.products).where(and(eq(schema.products.id, id), eq(schema.products.ownerId, owner.id)));
  if (!before) return { error: "Product not found" };
  const active = fd.get("active") === "on";
  await logProductChanges(owner.id, id, before, { name: d.name, priceCents: d.priceCents, costCents: d.costCents, barcode: d.barcode ?? null, active }, owner.name);
  await db
    .update(schema.products)
    .set({
      name: d.name,
      barcode: d.barcode ?? null,
      categoryId: await categoryId(owner.id, d.category),
      unit: d.unit,
      priceCents: d.priceCents,
      costCents: d.costCents,
      taxType: d.taxType,
      kraItemClass: d.kraItemClass ?? null,
      active,
    })
    .where(and(eq(schema.products.id, id), eq(schema.products.ownerId, owner.id)));
  revalidatePath("/dashboard/products");
  redirect("/dashboard/products");
}

/**
 * Bulk import from pasted spreadsheet rows:
 * name, barcode, price, cost, stock, category  (comma or tab separated)
 * A product Billie already has (same barcode, or same name) is updated, not added
 * again: its price, and its buying price and category when the file has them.
 * Stock is only added for new products, so importing a file twice can't double it.
 */
export async function importProducts(_: FormState, fd: FormData): Promise<FormState> {
  const { owner, shop } = await getBackOffice();
  await assertWritable(owner.id);
  const text = str(fd, "rows");
  const rows = text.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
  const existing = await db
    .select({
      id: schema.products.id,
      name: schema.products.name,
      barcode: schema.products.barcode,
      priceCents: schema.products.priceCents,
    })
    .from(schema.products)
    .where(and(eq(schema.products.ownerId, owner.id), isNull(schema.products.deletedAt)))
    .orderBy(schema.products.id);
  const used = new Set<number>();
  let added = 0;
  let updated = 0;
  const problems: string[] = [];
  for (const [i, row] of rows.entries()) {
    const cols = row.split(row.includes("\t") ? "\t" : ",").map((c) => c.trim());
    const [name, barcode, price, cost, qty, category] = cols;
    if (i === 0 && /name/i.test(name) && /price/i.test(row)) continue; // header row
    const priceCents = toCents(price ?? "");
    if (!name || !(priceCents > 0)) {
      problems.push(`Line ${i + 1}: needs a name and a price`);
      continue;
    }
    const costCents = cost ? Math.max(0, toCents(cost) || 0) : 0;
    const match = matchImportRow(existing, { name, barcode: barcode || undefined, priceCents }, used);
    if (match) {
      used.add(match.id);
      const set: Partial<typeof schema.products.$inferInsert> = { priceCents };
      if (costCents > 0) set.costCents = costCents;
      if (category) set.categoryId = await categoryId(owner.id, category);
      if (barcode && !match.barcode && !(await barcodeTaken(owner.id, barcode))) set.barcode = barcode;
      await db.update(schema.products).set(set).where(eq(schema.products.id, match.id));
      updated++;
      continue;
    }
    if (await barcodeTaken(owner.id, barcode || undefined)) {
      problems.push(`Line ${i + 1}: barcode ${barcode} already used`);
      continue;
    }
    const [res] = await db.insert(schema.products).values({
      ownerId: owner.id,
      name,
      barcode: barcode || null,
      priceCents,
      costCents,
      categoryId: await categoryId(owner.id, category || undefined),
    });
    used.add(res.insertId);
    await db.insert(schema.stock).values({ shopId: shop.id, productId: res.insertId, quantity: 0 });
    const q = Number(qty);
    if (q > 0) {
      await changeStock({ shopId: shop.id, productId: res.insertId, change: q, reason: "receive", note: "Import", byName: owner.name });
    }
    added++;
  }
  revalidatePath("/dashboard/products");
  revalidatePath("/dashboard/stock");
  const done = [`Added ${added}`, updated ? `updated ${updated} you already had` : ""].filter(Boolean).join(", ");
  if (problems.length) return { error: `${done}. Skipped: ${problems.slice(0, 5).join("; ")}${problems.length > 5 ? "…" : ""}` };
  return { ok: `${done}.` };
}

/** Joins products saved more than once back into one. */
export async function mergeDuplicatesAction(): Promise<FormState> {
  const owner = await requireWritableOwner();
  const { products, removed } = await mergeDuplicates(owner.id);
  revalidatePath("/dashboard/products");
  revalidatePath("/dashboard/stock");
  return removed
    ? { ok: `Merged ${products} product${products === 1 ? "" : "s"} that were listed more than once (${removed} extra cop${removed === 1 ? "y" : "ies"} removed). Sales and stock were kept.` }
    : { ok: "No duplicate products found" };
}

/** Deletes the ticked products (or the one product on its edit page). */
export async function deleteProductsAction(_: FormState, fd: FormData): Promise<FormState> {
  const owner = await requireWritableOwner();
  const ids = fd.getAll("ids").map(Number);
  if (!ids.length) return { error: "Tick the products to delete first" };
  const { removed, archived } = await deleteProducts(owner.id, ids);
  revalidatePath("/dashboard/products");
  revalidatePath("/dashboard/stock");
  const n = removed + archived;
  if (fd.get("from") === "edit") redirect("/dashboard/products");
  return n ? { ok: `Deleted ${n} product${n === 1 ? "" : "s"}` } : { error: "Nothing was deleted" };
}
