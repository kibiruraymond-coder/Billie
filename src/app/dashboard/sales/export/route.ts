import { and, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBackOffice } from "@/lib/current-shop";
import { startOfShopDay } from "@/lib/time";

const ranges = { today: 0, week: 6, month: 29, quarter: 89 } as const;

function cell(v: unknown) {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// One row per item sold, ready to open in Excel.
export async function GET(req: Request) {
  const { shop } = await getBackOffice();
  const r = new URL(req.url).searchParams.get("range") as keyof typeof ranges;
  const range = r in ranges ? r : "today";
  const from = startOfShopDay(new Date(), ranges[range]);

  const sales = await db
    .select()
    .from(schema.sales)
    .where(and(eq(schema.sales.shopId, shop.id), gte(schema.sales.createdAt, from)))
    .orderBy(schema.sales.id);
  const ids = sales.map((s) => s.id);
  const [items, pays] = ids.length
    ? await Promise.all([
        db.select().from(schema.saleItems).where(inArray(schema.saleItems.saleId, ids)),
        db.select().from(schema.payments).where(inArray(schema.payments.saleId, ids)),
      ])
    : [[], []];
  // A split sale has a cash row and an M-Pesa row.
  const payBy = new Map<number, { label: string; reference: string; cashCents: number; mpesaCents: number }>();
  for (const p of pays) {
    const e = payBy.get(p.saleId) ?? { label: "", reference: "", cashCents: 0, mpesaCents: 0 };
    if (p.method === "cash") e.cashCents += p.amountCents;
    else {
      e.mpesaCents += p.amountCents;
      if (p.reference) e.reference = p.reference;
    }
    e.label = e.cashCents && e.mpesaCents ? "Cash + M-Pesa" : e.mpesaCents ? "M-Pesa" : "Cash";
    payBy.set(p.saleId, e);
  }

  const header = ["Receipt", "Date", "Time", "Sold by", "Status", "Payment", "Cash part", "M-Pesa part", "M-Pesa code", "Item", "Quantity", "Unit price", "Line total", "Unit cost", "Profit", "Tax", "KRA invoice", "KRA status"];
  const rows = [header.join(",")];
  for (const s of sales) {
    const local = new Date(s.createdAt.getTime() + 3 * 3600_000).toISOString();
    const p = payBy.get(s.id);
    // The cash and M-Pesa amounts go on the sale's first line only, so a column total in Excel is right.
    for (const [n, i] of items.filter((x) => x.saleId === s.id).entries()) {
      const profit = i.lineTotalCents - Math.round(i.unitCostCents * i.quantity);
      rows.push(
        [
          s.receiptNo, local.slice(0, 10), local.slice(11, 16), s.sellerName, s.status,
          p?.label ?? "Cash",
          n === 0 ? ((p?.cashCents ?? 0) / 100).toFixed(2) : "",
          n === 0 ? ((p?.mpesaCents ?? 0) / 100).toFixed(2) : "",
          p?.reference ?? "",
          i.name, i.quantity, (i.unitPriceCents / 100).toFixed(2), (i.lineTotalCents / 100).toFixed(2),
          (i.unitCostCents / 100).toFixed(2), (profit / 100).toFixed(2),
          { vat16: "VAT 16%", zero: "Zero-rated", exempt: "Exempt" }[i.taxType],
          s.etimsInvoiceNo ?? "", s.etimsStatus === "none" ? "" : s.etimsStatus,
        ].map(cell).join(","),
      );
    }
  }
  const name = `billie-sales-${shop.name.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}-${range}.csv`;
  return new Response("﻿" + rows.join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
    },
  });
}
