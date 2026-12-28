import { shortPhone } from "@/lib/payer";
import { notFound } from "next/navigation";
import { eq, inArray } from "drizzle-orm";
import { db, schema } from "@/db";
import { getOwner, getSeller } from "@/lib/auth";
import { formatKes, formatQty } from "@/lib/money";
import { formatShopTime } from "@/lib/time";
import { PrintOnLoad } from "@/components/pos/PrintOnLoad";
import QRCode from "qrcode";
import { receiptQrUrl } from "@/lib/etims";

export default async function ReceiptPage({ params, searchParams }: PageProps<"/pos/receipt/[id]">) {
  const id = Number((await params).id);
  const print = (await searchParams).print === "1";
  const [sale] = await db.select().from(schema.sales).where(eq(schema.sales.id, id));
  if (!sale) notFound();
  const [shop] = await db.select().from(schema.shops).where(eq(schema.shops.id, sale.shopId));

  // The shop's owner and managers at its till can see any receipt; cashiers only their own.
  const [owner, seller] = await Promise.all([getOwner(), getSeller()]);
  const allowed =
    owner?.id === shop.ownerId ||
    (seller?.shopId === shop.id && (seller.role !== "cashier" || sale.staffId === seller.staffId));
  if (!allowed) notFound();

  const [items, pays] = await Promise.all([
    db.select().from(schema.saleItems).where(eq(schema.saleItems.saleId, id)),
    db.select().from(schema.payments).where(eq(schema.payments.saleId, id)),
  ]);

  // Show "0.5 kg" for loose goods. Units come from the product; deleted products fall back to a plain number.
  const productIds = [...new Set(items.map((i) => i.productId))];
  const units = new Map(
    productIds.length
      ? (
          await db
            .select({ id: schema.products.id, unit: schema.products.unit })
            .from(schema.products)
            .where(inArray(schema.products.id, productIds))
        ).map((p) => [p.id, p.unit])
      : [],
  );

  const vatCents = items
    .filter((i) => i.taxType === "vat16")
    .reduce((s, i) => s + Math.round((i.lineTotalCents * 16) / 116), 0);
  const kra =
    sale.etimsStatus === "sent" && shop.kraPin && sale.etimsSignature
      ? await QRCode.toString(receiptQrUrl(shop.etimsEnv, shop.kraPin, shop.etimsBranchId, sale.etimsSignature), {
          type: "svg",
          margin: 0,
          width: 120,
        })
      : null;

  return (
    <main className="mx-auto w-[80mm] bg-white p-3 font-mono text-[12px] leading-tight text-black">
      {print && <PrintOnLoad />}
      <div className="text-center">
        <div className="text-base font-bold">{shop.name}</div>
        {shop.location && <div>{shop.location}</div>}
        {shop.phone && <div>Tel {shop.phone}</div>}
        {shop.kraPin && <div>KRA PIN {shop.kraPin}</div>}
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      <div className="flex justify-between"><span>Receipt #{sale.receiptNo}</span><span>{formatShopTime(sale.createdAt)}</span></div>
      <div>Served by {sale.sellerName}</div>
      {sale.status === "voided" && <div className="mt-1 text-center font-bold">*** VOIDED ***</div>}
      <div className="my-2 border-t border-dashed border-black" />
      {items.map((i) => (
        <div key={i.id} className="mb-1">
          <div>{i.name}</div>
          <div className="flex justify-between pl-2">
            <span>{formatQty(i.quantity, units.get(i.productId) ?? "piece")} × {formatKes(i.unitPriceCents).replace("KES ", "")}</span>
            <span>{formatKes(i.lineTotalCents).replace("KES ", "")}</span>
          </div>
        </div>
      ))}
      <div className="my-2 border-t border-dashed border-black" />
      <div className="flex justify-between text-sm font-bold"><span>TOTAL</span><span>{formatKes(sale.totalCents)}</span></div>
      {pays.map((p) => (
        <div key={p.id} className="flex justify-between">
          <span>{p.method === "cash" ? "Cash" : "M-Pesa"}{p.reference ? ` ${p.reference}` : ""}{p.payerName ? ` (${p.payerName.split(" ")[0]})` : p.method === "mpesa" && shortPhone(p.phone) ? ` (${shortPhone(p.phone)})` : ""}</span>
          {/* Cash shows what was handed over (change is on the next line). */}
          <span>{formatKes(p.method === "cash" ? p.amountCents + sale.changeCents : p.amountCents).replace("KES ", "")}</span>
        </div>
      ))}
      {sale.changeCents > 0 && (
        <div className="flex justify-between"><span>Change</span><span>{formatKes(sale.changeCents).replace("KES ", "")}</span></div>
      )}
      {vatCents > 0 && (
        <div className="flex justify-between text-[11px]"><span>Includes VAT 16%</span><span>{formatKes(vatCents).replace("KES ", "")}</span></div>
      )}
      {sale.etimsStatus !== "none" && (
        <>
          <div className="my-2 border-t border-dashed border-black" />
          <div className="text-center font-bold">KRA eTIMS</div>
          {sale.etimsStatus === "sent" ? (
            <div className="text-[11px]">
              {shop.etimsSdcId && <div>SCU ID: {shop.etimsSdcId}</div>}
              {shop.etimsMrcNo && <div>MRC: {shop.etimsMrcNo}</div>}
              <div>Invoice: {sale.etimsInvoiceNo} · Receipt: {sale.etimsReceiptNo}/{sale.etimsTotalReceiptNo}</div>
              {sale.etimsInternalData && <div className="break-all">Internal data: {sale.etimsInternalData}</div>}
              {sale.etimsSignature && <div className="break-all">Signature: {sale.etimsSignature}</div>}
              {sale.etimsSdcTime && <div>SCU time: {sale.etimsSdcTime}</div>}
              {kra && <div className="mx-auto mt-2 w-[30mm]" dangerouslySetInnerHTML={{ __html: kra }} />}
            </div>
          ) : (
            <div className="text-center text-[11px]">Invoice {sale.etimsInvoiceNo} is being sent to KRA</div>
          )}
        </>
      )}
      <div className="my-2 border-t border-dashed border-black" />
      <div className="text-center">{shop.receiptFooter || "Thank you for shopping with us!"}</div>
      <div className="mt-1 text-center text-[10px]">Powered by Billie</div>
      <div className="no-print mt-4 flex gap-2 font-sans">
        <PrintButton />
      </div>
    </main>
  );
}

function PrintButton() {
  return <PrintOnLoad button />;
}
