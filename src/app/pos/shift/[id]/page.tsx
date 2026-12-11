import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getOwner, getSeller } from "@/lib/auth";
import { formatKes } from "@/lib/money";
import { formatShopTime } from "@/lib/time";
import { shiftReport } from "@/lib/shifts";
import { PrintOnLoad } from "@/components/pos/PrintOnLoad";
import { lockTill } from "../../actions";

/** A shift's end-of-day (Z) report, sized for an 80 mm receipt printer. */
export default async function ShiftReportPage({ params, searchParams }: PageProps<"/pos/shift/[id]">) {
  const id = Number((await params).id);
  const print = (await searchParams).print === "1";
  const r = await shiftReport(id);
  if (!r) notFound();
  const { shift } = r;
  const [shop] = await db.select().from(schema.shops).where(eq(schema.shops.id, shift.shopId));

  // The owner sees every report; managers at the till see their shop's; cashiers only their own.
  const [owner, seller] = await Promise.all([getOwner(), getSeller()]);
  const isOwner = owner?.id === shop.ownerId;
  const allowed =
    isOwner ||
    (seller?.shopId === shop.id && (seller.role !== "cashier" || (shift.staffId !== null && shift.staffId === seller.staffId)));
  if (!allowed) notFound();

  const kes = (c: number) => formatKes(c).replace("KES ", "");
  const row = (label: string, value: string, bold = false) => (
    <div className={`flex justify-between ${bold ? "font-bold" : ""}`}><span>{label}</span><span>{value}</span></div>
  );
  const diff = r.differenceCents;

  return (
    <main className="mx-auto w-[80mm] bg-white p-3 font-mono text-[12px] leading-tight text-black">
      {print && <PrintOnLoad />}
      <div className="text-center">
        <div className="text-base font-bold">{shop.name}</div>
        <div className="font-bold">{shift.closedAt ? "END OF SHIFT (Z) REPORT" : "SHIFT SO FAR (X) REPORT"}</div>
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      {row("Cashier", shift.sellerName)}
      {row("Opened", formatShopTime(shift.openedAt))}
      {row("Closed", shift.closedAt ? formatShopTime(shift.closedAt) : "still open")}
      {shift.closedBy && shift.closedBy !== shift.sellerName && row("Closed by", shift.closedBy)}
      <div className="my-2 border-t border-dashed border-black" />
      {row("Sales", String(r.salesCount))}
      {row("TOTAL SALES", kes(r.totalCents), true)}
      {row("  Cash", kes(r.cashCents))}
      {row("  M-Pesa (automatic)", kes(r.mpesaPromptCents))}
      {row("  M-Pesa (code typed)", kes(r.mpesaCodeCents))}
      {row(`Voided (${r.voidCount})`, kes(r.voidCents))}
      {r.voids.map((v) => (
        <div key={v.receiptNo} className="pl-2 text-[11px]">#{v.receiptNo} {kes(v.totalCents)} by {v.voidedBy}: {v.voidReason}</div>
      ))}
      <div className="my-2 border-t border-dashed border-black" />
      <div className="font-bold">CASH DRAWER</div>
      {row("Opening float", kes(shift.openingFloatCents))}
      {row("+ Cash sales", kes(r.cashCents))}
      {row("= Expected cash", kes(r.expectedCashCents), true)}
      {shift.countedCashCents !== null ? (
        <>
          {row("Counted cash", kes(shift.countedCashCents), true)}
          {row(diff! < 0 ? "SHORT" : diff! > 0 ? "OVER" : "Balanced", diff === 0 ? "0" : kes(Math.abs(diff!)), true)}
        </>
      ) : (
        shift.closedAt && row("Counted cash", "not counted")
      )}
      {shift.closeNote && <div className="mt-1">Note: {shift.closeNote}</div>}
      <div className="my-2 border-t border-dashed border-black" />
      <div className="mt-6">Cashier sign: ________________</div>
      <div className="mt-4">Manager sign: ________________</div>
      <div className="mt-3 text-center text-[10px]">Printed {formatShopTime(new Date())} · Billie</div>
      <div className="no-print mt-4 space-y-2 font-sans">
        <PrintOnLoad button />
        {isOwner && !seller ? (
          <Link href="/dashboard/shifts" className="btn-secondary block w-full text-center">Back to shift reports</Link>
        ) : shift.closedAt ? (
          <form action={lockTill}>
            <button className="btn-secondary w-full" type="submit">Done, lock the till</button>
          </form>
        ) : (
          <Link href="/pos" className="btn-secondary block w-full text-center">Back to till</Link>
        )}
      </div>
    </main>
  );
}
