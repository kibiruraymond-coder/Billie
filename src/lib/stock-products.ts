import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";

/** Active products with their cost, for receiving stock and purchase orders. */
export async function receivableProducts(ownerId: number) {
  return db
    .select({ id: schema.products.id, name: schema.products.name, barcode: schema.products.barcode, costCents: schema.products.costCents, unit: schema.products.unit })
    .from(schema.products)
    .where(and(eq(schema.products.ownerId, ownerId), eq(schema.products.active, true)))
    .orderBy(schema.products.name);
}
