import "server-only";
import { and, count, desc, eq, gte, inArray, max, sum } from "drizzle-orm";
import { db, schema } from "@/db";
import { accountOf } from "./billing-store";
import { toCustomer, type Customer } from "./admin";

const DAY = 24 * 3600_000;

/** Every account with its shops, what it has paid Billie, and how much it sells. */
export async function loadCustomers(ownerIds?: number[], now = new Date()): Promise<Customer[]> {
  const only = ownerIds?.length ? ownerIds : null;
  if (ownerIds && !only) return [];
  const since = new Date(now.getTime() - 30 * DAY);
  const [owners, shops, paid, sales] = await Promise.all([
    db.select().from(schema.owners).where(only ? inArray(schema.owners.id, only) : undefined),
    db
      .select({ id: schema.shops.id, ownerId: schema.shops.ownerId, name: schema.shops.name })
      .from(schema.shops)
      .where(only ? inArray(schema.shops.ownerId, only) : undefined)
      .orderBy(schema.shops.id),
    db
      .select({ ownerId: schema.billingPayments.ownerId, total: sum(schema.billingPayments.amountCents), last: max(schema.billingPayments.paidAt) })
      .from(schema.billingPayments)
      .where(and(eq(schema.billingPayments.status, "paid"), only ? inArray(schema.billingPayments.ownerId, only) : undefined))
      .groupBy(schema.billingPayments.ownerId),
    db
      .select({ shopId: schema.sales.shopId, n: count(), last: max(schema.sales.createdAt) })
      .from(schema.sales)
      .where(and(eq(schema.sales.status, "completed"), gte(schema.sales.createdAt, since)))
      .groupBy(schema.sales.shopId),
  ]);
  // Last sale ever (not just the last 30 days), so a shop that stopped selling shows when.
  const lastEver = await db
    .select({ shopId: schema.sales.shopId, last: max(schema.sales.createdAt) })
    .from(schema.sales)
    .where(only ? inArray(schema.sales.shopId, shops.map((s) => s.id).concat(-1)) : undefined)
    .groupBy(schema.sales.shopId);

  const shopOwner = new Map(shops.map((s) => [s.id, s.ownerId]));
  const shopNames = new Map<number, string[]>();
  for (const s of shops) shopNames.set(s.ownerId, [...(shopNames.get(s.ownerId) ?? []), s.name]);
  const paidBy = new Map(paid.map((p) => [p.ownerId, p]));
  const sales30 = new Map<number, number>();
  for (const s of sales) {
    const o = shopOwner.get(s.shopId);
    if (o !== undefined) sales30.set(o, (sales30.get(o) ?? 0) + Number(s.n));
  }
  const lastSale = new Map<number, Date>();
  for (const s of lastEver) {
    const o = shopOwner.get(s.shopId);
    if (o === undefined || !s.last) continue;
    const d = new Date(s.last);
    const cur = lastSale.get(o);
    if (!cur || d > cur) lastSale.set(o, d);
  }

  return owners.map((o) =>
    toCustomer(
      { ...accountOf(o), id: o.id, businessName: o.businessName, name: o.name, email: o.email, phone: o.phone, adminNote: o.adminNote },
      {
        shopNames: shopNames.get(o.id) ?? [],
        totalPaidCents: Number(paidBy.get(o.id)?.total ?? 0),
        lastPaidAt: paidBy.get(o.id)?.last ? new Date(paidBy.get(o.id)!.last!) : null,
        sales30: sales30.get(o.id) ?? 0,
        lastSaleAt: lastSale.get(o.id) ?? null,
      },
      now,
    ),
  );
}

export type PaymentRow = Awaited<ReturnType<typeof loadPayments>>[number];

/** Payments to Billie, newest first, with the business that paid. */
export async function loadPayments(opts: { status?: "paid" | "pending" | "failed"; ownerId?: number; limit?: number } = {}) {
  const conds = [
    opts.status ? eq(schema.billingPayments.status, opts.status) : undefined,
    opts.ownerId ? eq(schema.billingPayments.ownerId, opts.ownerId) : undefined,
  ].filter(Boolean);
  return db
    .select({
      id: schema.billingPayments.id,
      ownerId: schema.billingPayments.ownerId,
      businessName: schema.owners.businessName,
      ownerName: schema.owners.name,
      kind: schema.billingPayments.kind,
      units: schema.billingPayments.units,
      amountCents: schema.billingPayments.amountCents,
      method: schema.billingPayments.method,
      status: schema.billingPayments.status,
      phone: schema.billingPayments.phone,
      mpesaCode: schema.billingPayments.mpesaCode,
      note: schema.billingPayments.note,
      resultDesc: schema.billingPayments.resultDesc,
      recordedBy: schema.billingPayments.recordedBy,
      createdAt: schema.billingPayments.createdAt,
      paidAt: schema.billingPayments.paidAt,
    })
    .from(schema.billingPayments)
    .leftJoin(schema.owners, eq(schema.owners.id, schema.billingPayments.ownerId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(schema.billingPayments.createdAt), desc(schema.billingPayments.id))
    .limit(opts.limit ?? 10_000);
}

/** Paid payments since `from` (by the date the money arrived), for totals and charts. */
export async function paidSince(from: Date) {
  const rows = await db
    .select({ amountCents: schema.billingPayments.amountCents, paidAt: schema.billingPayments.paidAt })
    .from(schema.billingPayments)
    .where(and(eq(schema.billingPayments.status, "paid"), gte(schema.billingPayments.paidAt, from)));
  return rows.filter((r): r is { amountCents: number; paidAt: Date } => r.paidAt !== null);
}

export async function paidAllTime() {
  const [r] = await db
    .select({ total: sum(schema.billingPayments.amountCents) })
    .from(schema.billingPayments)
    .where(eq(schema.billingPayments.status, "paid"));
  return Number(r?.total ?? 0);
}
