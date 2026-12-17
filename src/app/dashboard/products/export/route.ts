import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBackOffice } from "@/lib/current-shop";
import { productsWorkbook } from "@/lib/products-export";

// Every product (hidden ones too, not deleted ones) with stock at the open shop, as Excel.
export async function GET() {
  const { owner, shop } = await getBackOffice();
  const rows = await db
    .select({
      name: schema.products.name,
      barcode: schema.products.barcode,
      costCents: schema.products.costCents,
      priceCents: schema.products.priceCents,
      quantity: schema.stock.quantity,
      category: schema.categories.name,
      active: schema.products.active,
    })
    .from(schema.products)
    .leftJoin(schema.categories, eq(schema.categories.id, schema.products.categoryId))
    .leftJoin(schema.stock, and(eq(schema.stock.productId, schema.products.id), eq(schema.stock.shopId, shop.id)))
    .where(and(eq(schema.products.ownerId, owner.id), isNull(schema.products.deletedAt)))
    .orderBy(schema.products.name);

  const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const name = `billie-products-${shop.name.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}-${day}.xlsx`;
  return new Response(new Uint8Array(productsWorkbook(rows)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}
