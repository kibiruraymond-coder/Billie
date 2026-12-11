import "server-only";
import { and, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { SaleError } from "./sales";

type Person = { shopId: number; staffId: number | null };

function personFilter(p: Person) {
  return and(
    eq(schema.shifts.shopId, p.shopId),
    p.staffId === null ? isNull(schema.shifts.staffId) : eq(schema.shifts.staffId, p.staffId),
    isNull(schema.shifts.closedAt),
  );
}

/** The shift this person has open at this shop, if any. */
export async function getOpenShift(p: Person) {
  const [shift] = await db.select().from(schema.shifts).where(personFilter(p)).orderBy(desc(schema.shifts.id)).limit(1);
  return shift ?? null;
}

/** Opens the till for one person with the cash float in the drawer. */
export async function openShift(p: Person & { sellerName: string; openingFloatCents: number }) {
  const float = Math.round(p.openingFloatCents);
  if (!Number.isFinite(float) || float < 0) throw new SaleError("Enter the cash in the drawer (0 or more)");
  const existing = await getOpenShift(p);
  if (existing) return existing;
  const [res] = await db.insert(schema.shifts).values({
    shopId: p.shopId,
    staffId: p.staffId,
    sellerName: p.sellerName,
    openingFloatCents: float,
  });
  const [shift] = await db.select().from(schema.shifts).where(eq(schema.shifts.id, res.insertId));
  return shift;
}

export type ShiftReport = NonNullable<Awaited<ReturnType<typeof shiftReport>>>;

/** Everything on a shift's end-of-day (Z) report. Money in cents. */
export async function shiftReport(shiftId: number) {
  const [shift] = await db.select().from(schema.shifts).where(eq(schema.shifts.id, shiftId));
  if (!shift) return null;

  const byStatus = await db
    .select({
      status: schema.sales.status,
      count: sql<number>`count(*)`,
      totalCents: sql<number>`coalesce(sum(${schema.sales.totalCents}), 0)`,
    })
    .from(schema.sales)
    .where(eq(schema.sales.shiftId, shiftId))
    .groupBy(schema.sales.status);

  const byMethod = await db
    .select({
      method: schema.payments.method,
      manual: schema.payments.manual,
      count: sql<number>`count(*)`,
      amountCents: sql<number>`coalesce(sum(${schema.payments.amountCents}), 0)`,
    })
    .from(schema.payments)
    .innerJoin(schema.sales, eq(schema.sales.id, schema.payments.saleId))
    .where(and(eq(schema.sales.shiftId, shiftId), eq(schema.sales.status, "completed")))
    .groupBy(schema.payments.method, schema.payments.manual);

  const voids = await db
    .select({
      receiptNo: schema.sales.receiptNo,
      totalCents: schema.sales.totalCents,
      voidedBy: schema.sales.voidedBy,
      voidReason: schema.sales.voidReason,
    })
    .from(schema.sales)
    .where(and(eq(schema.sales.shiftId, shiftId), eq(schema.sales.status, "voided")))
    .orderBy(schema.sales.receiptNo);

  const completed = byStatus.find((r) => r.status === "completed");
  const voided = byStatus.find((r) => r.status === "voided");
  const sum = (rows: typeof byMethod) => rows.reduce((s, r) => s + Number(r.amountCents), 0);
  const cashCents = sum(byMethod.filter((r) => r.method === "cash"));
  const mpesaPromptCents = sum(byMethod.filter((r) => r.method === "mpesa" && !r.manual));
  const mpesaCodeCents = sum(byMethod.filter((r) => r.method === "mpesa" && r.manual));
  // A closed shift keeps the figure the cashier was held to, even if a sale is voided later.
  const expectedCashCents = shift.expectedCashCents ?? shift.openingFloatCents + cashCents;

  return {
    shift,
    salesCount: Number(completed?.count ?? 0),
    totalCents: Number(completed?.totalCents ?? 0),
    cashCents,
    mpesaPromptCents,
    mpesaCodeCents,
    voidCount: Number(voided?.count ?? 0),
    voidCents: Number(voided?.totalCents ?? 0),
    voids,
    expectedCashCents,
    // Positive = more cash than expected, negative = short.
    differenceCents: shift.countedCashCents === null ? null : shift.countedCashCents - expectedCashCents,
  };
}

/**
 * Closes a shift. `countedCashCents` is what the cashier counted in the drawer;
 * null when the owner closes a shift someone forgot to close.
 */
export async function closeShift(opts: { shiftId: number; shopId: number; countedCashCents: number | null; closedBy: string; note?: string }) {
  const counted = opts.countedCashCents === null ? null : Math.round(opts.countedCashCents);
  if (counted !== null && (!Number.isFinite(counted) || counted < 0)) throw new SaleError("Enter the cash you counted (0 or more)");
  const report = await shiftReport(opts.shiftId);
  if (!report || report.shift.shopId !== opts.shopId) throw new SaleError("Shift not found");
  if (report.shift.closedAt) throw new SaleError("This till is already closed");
  await db
    .update(schema.shifts)
    .set({
      closedAt: new Date(),
      countedCashCents: counted,
      expectedCashCents: report.expectedCashCents,
      closedBy: opts.closedBy,
      closeNote: opts.note?.trim().slice(0, 255) || null,
    })
    .where(and(eq(schema.shifts.id, opts.shiftId), isNull(schema.shifts.closedAt)));
  return shiftReport(opts.shiftId);
}

/** Shifts opened at a shop between two times, newest first, with their totals. */
export async function shiftsBetween(shopId: number, from: Date, to: Date) {
  const rows = await db
    .select()
    .from(schema.shifts)
    .where(and(eq(schema.shifts.shopId, shopId), gte(schema.shifts.openedAt, from), lt(schema.shifts.openedAt, to)))
    .orderBy(desc(schema.shifts.openedAt));
  return Promise.all(rows.map((r) => shiftReport(r.id).then((rep) => rep!)));
}

/** Shifts still open at a shop, whenever they were opened. */
export async function openShifts(shopId: number) {
  const rows = await db
    .select()
    .from(schema.shifts)
    .where(and(eq(schema.shifts.shopId, shopId), isNull(schema.shifts.closedAt)))
    .orderBy(schema.shifts.openedAt);
  return Promise.all(rows.map((r) => shiftReport(r.id).then((rep) => rep!)));
}
