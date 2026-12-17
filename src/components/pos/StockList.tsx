"use client";
import { useMemo, useState } from "react";
import { formatKes } from "@/lib/money";

type Item = {
  id: number;
  name: string;
  barcode: string | null;
  priceCents: number;
  unit: string;
  category: string | null;
  stock: number | null;
  low: number;
};

/** What's in stock and the price of everything, for anyone at the till. Look only: changes are made in the dashboard. */
export function StockList({ products, onClose }: { products: Item[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return products.filter(
      (p) =>
        (!t || p.name.toLowerCase().includes(t) || p.barcode === t) &&
        (!onlyLow || (p.stock ?? 0) <= p.low),
    );
  }, [products, q, onlyLow]);
  const lowCount = products.filter((p) => (p.stock ?? 0) <= p.low).length;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Stock">
      <div className="flex h-[92dvh] w-full max-w-2xl flex-col rounded-t-2xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-semibold">Stock</h2>
          <span className="text-sm text-slate-500">{products.length} products</span>
          <button type="button" className="btn-secondary ml-auto" onClick={onClose}>Close</button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            autoFocus
            className="input flex-1"
            placeholder="Search name or scan barcode"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
          />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} />
            Running low ({lowCount})
          </label>
        </div>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-left text-slate-500">
              <tr><th className="py-2">Product</th><th className="text-right">Price</th><th className="text-right">In stock</th></tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const qty = p.stock ?? 0;
                return (
                  <tr key={p.id} className="border-t border-slate-100">
                    <td className="py-2">
                      {p.name}
                      {p.category && <span className="ml-2 text-xs text-slate-500">{p.category}</span>}
                    </td>
                    <td className="text-right">{formatKes(p.priceCents)}</td>
                    <td className={`text-right font-medium ${qty <= 0 ? "text-red-700" : qty <= p.low ? "text-amber-700" : ""}`}>
                      {qty}{p.unit !== "piece" && <span className="ml-1 text-xs text-slate-500">{p.unit}</span>}
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><td colSpan={3} className="py-6 text-center text-slate-500">No matching products.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">To change prices or stock, the owner uses the dashboard.</p>
      </div>
    </div>
  );
}
