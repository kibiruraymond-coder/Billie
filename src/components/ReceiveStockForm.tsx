"use client";
import { useState } from "react";
import { ActionForm } from "./ActionForm";
import { SubmitButton } from "./SubmitButton";
import { ProductPicker } from "./ProductPicker";
import { adjustStock } from "@/app/dashboard/stock/actions";
import { formatKes } from "@/lib/money";

type P = { id: number; name: string; barcode: string | null; costCents: number; unit: string };

/** Receive a delivery (with its buying price and total) or record a stock count. */
export function ReceiveStockForm({ products }: { products: P[] }) {
  const [productId, setProductId] = useState<number | null>(null);
  const [mode, setMode] = useState<"receive" | "count">("receive");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const product = products.find((p) => p.id === productId) ?? null;

  const q = Number(qty.replace(/,/g, ""));
  const pr = Number(price.replace(/,/g, ""));
  const total = qty && price !== "" && Number.isFinite(q) && Number.isFinite(pr) ? Math.round(q * pr * 100) : null;
  const changed = product && price !== "" && Math.round(pr * 100) !== product.costCents;

  return (
    <ActionForm action={adjustStock} resetOnSuccess className="space-y-3">
      <div>
        <label className="label" htmlFor="productId">Product</label>
        <ProductPicker
          products={products}
          onChange={(id) => {
            setProductId(id);
            const p = products.find((x) => x.id === id);
            // Start from the last buying price; change it if the supplier's price changed.
            setPrice(p && p.costCents ? String(p.costCents / 100) : "");
            if (id === null) setQty("");
          }}
        />
      </div>
      <fieldset className="flex gap-4 text-sm">
        <label className="flex items-center gap-1">
          <input type="radio" name="mode" value="receive" checked={mode === "receive"} onChange={() => setMode("receive")} /> Delivery arrived
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" name="mode" value="count" checked={mode === "count"} onChange={() => setMode("count")} /> I counted it
        </label>
      </fieldset>
      <div className={mode === "receive" ? "grid grid-cols-2 gap-3" : ""}>
        <div>
          <label className="label" htmlFor="quantity">{mode === "receive" ? "Quantity" : "Quantity counted"}</label>
          <input className="input" id="quantity" name="quantity" inputMode="decimal" required value={qty} onChange={(e) => setQty(e.target.value)} />
        </div>
        {mode === "receive" && (
          <div>
            <label className="label" htmlFor="buyingPrice">Buying price (each)</label>
            <input className="input" id="buyingPrice" name="buyingPrice" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="KES" />
          </div>
        )}
      </div>
      {mode === "receive" && total !== null && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
          {qty} × {formatKes(Math.round(pr * 100))} = <b className="text-base">{formatKes(total)}</b>
          {changed && product && (
            <span className="block text-xs text-amber-700">
              Buying price changes from {formatKes(product.costCents)} to {formatKes(Math.round(pr * 100))}. Profit will use the new price.
            </span>
          )}
        </p>
      )}
      <div>
        <label className="label" htmlFor="note">Note (optional)</label>
        <input className="input" id="note" name="note" placeholder="e.g. Supplier invoice 1234" />
      </div>
      <SubmitButton>Save</SubmitButton>
    </ActionForm>
  );
}
