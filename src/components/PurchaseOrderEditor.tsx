"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ProductPicker } from "./ProductPicker";
import { saveOrderAction } from "@/app/dashboard/stock/orders/actions";
import { formatKes } from "@/lib/money";

type P = { id: number; name: string; barcode: string | null; costCents: number; unit: string };
export type DraftLine = { productId: number | null; quantity: string; price: string };
type Row = DraftLine & { key: number };

let keySeq = 1;
const toNum = (s: string) => Number(s.replace(/,/g, ""));

/**
 * Key in a whole delivery: products, quantities and buying prices, then receive it all at once.
 * A new empty line appears whenever the last one gets a product, so a scanner can keep going.
 */
export function PurchaseOrderEditor({
  products,
  initial,
}: {
  products: P[];
  initial?: { id?: number; supplier?: string; reference?: string; note?: string; lines: DraftLine[] };
}) {
  const router = useRouter();
  const mk = (l?: Partial<DraftLine>): Row => ({ key: keySeq++, productId: null, quantity: "", price: "", ...l });
  const [rows, setRows] = useState<Row[]>(() => [...(initial?.lines ?? []).map((l) => mk(l)), mk()]);
  const [supplier, setSupplier] = useState(initial?.supplier ?? "");
  const [reference, setReference] = useState(initial?.reference ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<null | "save" | "receive">(null);
  const byId = new Map(products.map((p) => [p.id, p]));

  const update = (key: number, patch: Partial<DraftLine>) =>
    setRows((rs) => {
      const next = rs.map((r) => (r.key === key ? { ...r, ...patch } : r));
      if (next[next.length - 1].productId !== null) next.push(mk());
      return next;
    });

  const filled = rows.filter((r) => r.productId !== null);
  const lineTotal = (r: Row) => {
    const q = toNum(r.quantity);
    const p = toNum(r.price);
    return Number.isFinite(q) && Number.isFinite(p) ? Math.round(q * p * 100) : 0;
  };
  const total = filled.reduce((s, r) => s + lineTotal(r), 0);

  async function save(receive: boolean) {
    setError(null);
    if (!filled.length) return setError("Add at least one product");
    const bad = filled.find((r) => !(toNum(r.quantity) > 0));
    if (bad) return setError(`Enter a quantity for ${byId.get(bad.productId!)?.name}`);
    setPending(receive ? "receive" : "save");
    const r = await saveOrderAction({
      id: initial?.id ?? null,
      supplier,
      reference,
      note,
      receive,
      lines: filled.map((l) => ({ productId: l.productId!, quantity: toNum(l.quantity), unitCostCents: l.price === "" ? null : Math.round(toNum(l.price) * 100) })),
    });
    setPending(null);
    if (!r.ok) return setError(r.error);
    router.push(`/dashboard/stock/orders/${r.id}`);
    router.refresh();
  }

  return (
    <form onSubmit={(e) => e.preventDefault()} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="supplier">Supplier</label>
          <input className="input" id="supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="e.g. Kenchic" />
        </div>
        <div>
          <label className="label" htmlFor="reference">Invoice / delivery no.</label>
          <input className="input" id="reference" value={reference} onChange={(e) => setReference(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="note">Note</label>
          <input className="input" id="note" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>

      <div className="hidden grid-cols-[1fr_7rem_8rem_8rem_2rem] gap-2 text-sm font-semibold text-slate-500 md:grid">
        <span>Product</span><span>Quantity</span><span>Buying price</span><span className="text-right">Total</span><span />
      </div>
      <ul className="space-y-3 md:space-y-2">
        {rows.map((r, i) => {
          const p = r.productId ? byId.get(r.productId) : undefined;
          const changed = p && r.price !== "" && Math.round(toNum(r.price) * 100) !== p.costCents;
          return (
            <li key={r.key} className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 p-2 md:grid-cols-[1fr_7rem_8rem_8rem_2rem] md:items-start md:border-0 md:p-0">
              <div className="col-span-2 md:col-span-1">
                <ProductPicker
                  products={products}
                  id={`po-product-${r.key}`}
                  name={`product-${r.key}`}
                  required={false}
                  initial={p ? { id: p.id, name: p.name, barcode: p.barcode } : null}
                  onChange={(id) => {
                    const np = id ? byId.get(id) : undefined;
                    update(r.key, { productId: id, price: r.price || (np?.costCents ? String(np.costCents / 100) : "") });
                    if (id) setTimeout(() => document.getElementById(`po-qty-${r.key}`)?.focus(), 0);
                  }}
                />
              </div>
              <input
                id={`po-qty-${r.key}`}
                className="input"
                inputMode="decimal"
                placeholder={`Qty${p && p.unit !== "piece" ? ` (${p.unit})` : ""}`}
                aria-label="Quantity"
                value={r.quantity}
                onChange={(e) => update(r.key, { quantity: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    document.getElementById(`po-price-${r.key}`)?.focus();
                  }
                }}
              />
              <div>
                <input
                  id={`po-price-${r.key}`}
                  className="input"
                  inputMode="decimal"
                  placeholder="Buying price"
                  aria-label="Buying price"
                  value={r.price}
                  onChange={(e) => update(r.key, { price: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const next = rows[i + 1];
                      if (next) document.getElementById(`po-product-${next.key}`)?.focus();
                    }
                  }}
                />
                {changed && <p className="mt-0.5 text-xs text-amber-700">was {formatKes(p.costCents)}</p>}
              </div>
              <span className="self-center text-right font-semibold md:pt-2">{r.productId ? formatKes(lineTotal(r)) : ""}</span>
              {r.productId !== null ? (
                <button type="button" className="self-center text-lg text-slate-400 hover:text-red-600" aria-label="Remove line" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                  ×
                </button>
              ) : <span />}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
        <span className="text-sm text-slate-500">{filled.length} product{filled.length === 1 ? "" : "s"}</span>
        <span className="ml-auto text-lg">Total <b>{formatKes(total)}</b></span>
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" disabled={!!pending} onClick={() => save(true)}>
          {pending === "receive" ? "Receiving…" : "Receive all into stock"}
        </button>
        <button type="button" className="btn-secondary" disabled={!!pending} onClick={() => save(false)}>
          {pending === "save" ? "Saving…" : "Save for later"}
        </button>
      </div>
      <p className="text-xs text-slate-500">A new buying price becomes the product&apos;s cost when you receive, so profit uses the newest price.</p>
    </form>
  );
}
