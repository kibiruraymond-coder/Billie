"use client";
import type { CartLine } from "@/lib/cart";
import { formatKes, formatQty, lineTotal } from "@/lib/money";
import type { Done } from "./PayDialog";

type Header = { name: string; location: string | null; phone: string | null; kraPin: string | null; footer: string | null };

export function DoneDialog({
  result,
  cart,
  seller,
  header,
  onNext,
}: {
  result: Done;
  cart: CartLine[];
  seller: string;
  header: Header;
  onNext: () => void;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Sale complete">
      <div className="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-t-2xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-h-[90vh] sm:rounded-2xl text-center shadow-xl">
        <div className="text-sm text-slate-500">
          {result.offline ? "Saved on this device. It will sync when the internet is back." : `Receipt #${result.receiptNo}`}
        </div>
        <div className="mt-2 text-lg font-semibold">Sale complete</div>
        {result.method === "cash" ? (
          <>
            <div className="mt-4 text-sm text-slate-600">Change</div>
            <div className="text-4xl font-bold text-teal-800">{formatKes(result.changeCents)}</div>
          </>
        ) : (
          <>
            {result.cashCents ? (
              <>
                <div className="mt-4 text-sm text-slate-600">Paid by cash and M-Pesa</div>
                <div className="text-2xl font-bold text-teal-800">{formatKes(result.totalCents)}</div>
                <div className="mt-1 text-sm">
                  Cash {formatKes(result.cashCents)} + M-Pesa {formatKes(result.totalCents - result.cashCents)}
                </div>
              </>
            ) : (
              <>
                <div className="mt-4 text-sm text-slate-600">Paid by M-Pesa</div>
                <div className="text-2xl font-bold text-teal-800">{formatKes(result.totalCents)}</div>
              </>
            )}
            {result.payerName && <div className="mt-1 font-semibold">from {result.payerName}</div>}
            {result.mpesaCode && <div className="mt-1 font-mono text-sm">{result.mpesaCode}</div>}
          </>
        )}
        <div className="mt-6 grid grid-cols-2 gap-2">
          {result.saleId ? (
            <a className="btn-secondary py-3" href={`/pos/receipt/${result.saleId}?print=1`} target="_blank" rel="noopener">
              Print receipt
            </a>
          ) : (
            <button type="button" className="btn-secondary py-3" onClick={() => printOffline(result, cart, seller, header)}>
              Print receipt
            </button>
          )}
          <button type="button" className="btn-primary py-3" autoFocus onClick={onNext}>New sale</button>
        </div>
      </div>
    </div>
  );
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

/** Prints a receipt from the device when there is no internet. */
function printOffline(result: Done, cart: CartLine[], seller: string, h: Header) {
  const w = window.open("", "_blank", "width=380,height=640");
  if (!w) return;
  const time = new Date().toLocaleString("en-KE", { timeZone: "Africa/Nairobi" });
  const rows = cart
    .map((l) => `<div>${esc(l.name)}</div><div class="r"><span>${esc(formatQty(l.quantity, l.unit))} × ${l.unitPriceCents / 100}</span><span>${lineTotal(l.quantity, l.unitPriceCents) / 100}</span></div>`)
    .join("");
  w.document.write(`<!doctype html><html><head><title>Receipt</title><style>
    @page{size:80mm auto;margin:0}body{font:12px monospace;width:72mm;margin:4mm}
    .c{text-align:center}.r{display:flex;justify-content:space-between;padding-left:6px}hr{border:0;border-top:1px dashed #000}
  </style></head><body>
    <div class="c"><b style="font-size:15px">${esc(h.name)}</b>${h.location ? `<br>${esc(h.location)}` : ""}${h.phone ? `<br>Tel ${esc(h.phone)}` : ""}${h.kraPin ? `<br>KRA PIN ${esc(h.kraPin)}` : ""}</div>
    <hr><div>${esc(time)}</div><div>Served by ${esc(seller)}</div><div>Offline sale, receipt number given on sync</div><hr>
    ${rows}<hr>
    <div class="r" style="padding:0"><b>TOTAL</b><b>${esc(formatKes(result.totalCents))}</b></div>
    ${result.cashCents ? `<div class="r" style="padding:0"><span>Cash</span><span>${result.cashCents / 100}</span></div>` : ""}
    <div class="r" style="padding:0"><span>${result.method === "cash" ? "Cash" : "M-Pesa " + esc(result.mpesaCode ?? "")}</span><span>${result.cashCents ? (result.totalCents - result.cashCents) / 100 : ""}</span></div>
    ${result.method === "cash" && result.changeCents > 0 ? `<div class="r" style="padding:0"><span>Change</span><span>${result.changeCents / 100}</span></div>` : ""}
    <hr><div class="c">${esc(h.footer || "Thank you for shopping with us!")}</div>
    <script>window.onload=function(){window.print()}</script>
  </body></html>`);
  w.document.close();
}
