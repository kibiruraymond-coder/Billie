"use client";
import { useRef, useState } from "react";
import { formatKes, lineTotal, qtyForAmount, roundQty, toCents, unitShort } from "@/lib/money";

/**
 * Asks "How much?" when a loose item (sold by kg or litre) is added at the till.
 * The cashier types the weight/volume, or the money the customer wants to spend
 * ("KES 50 worth") and Billie works out the quantity.
 */
export function MeasureDialog({
  name,
  unit,
  priceCents,
  onAdd,
  onCancel,
}: {
  name: string;
  unit: "kg" | "litre";
  priceCents: number;
  onAdd: (qty: number) => void;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<"qty" | "money">("qty");
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  function switchTo(m: "qty" | "money") {
    setMode(m);
    setText("");
    inputRef.current?.focus();
  }
  const u = unitShort(unit);
  const quick = [0.25, 0.5, 1, 2];

  const n = Number(text.replace(/[, ]/g, ""));
  const valid = text.trim() !== "" && Number.isFinite(n) && n > 0;
  const qty = !valid ? 0 : mode === "qty" ? roundQty(n) : qtyForAmount(toCents(n), priceCents);
  const ok = qty > 0;

  function submit(e?: React.FormEvent) {
    e?.preventDefault();
    if (ok) onAdd(qty);
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`How much ${name}?`}
      onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}
    >
      <form onSubmit={submit} className="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-t-2xl bg-white p-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-h-[90vh] sm:rounded-2xl shadow-xl">
        <div className="text-lg font-semibold">{name}</div>
        <div className="text-sm text-slate-500">{formatKes(priceCents)} per {unit}</div>

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 text-sm">
          <button
            type="button"
            onClick={() => switchTo("qty")}
            className={`rounded-md py-1.5 ${mode === "qty" ? "bg-white font-semibold shadow" : "text-slate-600"}`}
          >
            {unit === "kg" ? "Weight (kg)" : "Litres"}
          </button>
          <button
            type="button"
            onClick={() => switchTo("money")}
            className={`rounded-md py-1.5 ${mode === "money" ? "bg-white font-semibold shadow" : "text-slate-600"}`}
          >
            Money (KES)
          </button>
        </div>

        <label className="mt-4 block text-sm text-slate-600" htmlFor="measure-input">
          {mode === "qty" ? `How many ${unit === "kg" ? "kg" : "litres"}?` : "How much money's worth?"}
        </label>
        <div className="mt-1 flex items-center gap-2">
          {mode === "money" && <span className="text-slate-500">KES</span>}
          <input
            id="measure-input"
            ref={inputRef}
            autoFocus
            className="input text-2xl"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={mode === "qty" ? "0.5" : "50"}
          />
          {mode === "qty" && <span className="text-slate-500">{u}</span>}
        </div>

        {mode === "qty" && (
          <div className="mt-2 grid grid-cols-4 gap-2">
            {quick.map((q) => (
              <button key={q} type="button" className="btn-secondary py-2" onClick={() => onAdd(q)}>
                {q} {u}
              </button>
            ))}
          </div>
        )}

        <div className="mt-4 flex items-baseline justify-between rounded-lg bg-teal-50 px-3 py-2">
          <span className="text-sm text-slate-600">{ok ? `${qty} ${u}` : "\u00a0"}</span>
          <span className="text-2xl font-bold text-teal-800">{formatKes(ok ? lineTotal(qty, priceCents) : 0)}</span>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <button type="button" className="btn-secondary" onClick={onCancel}>Cancel</button>
          <button type="submit" className="btn-primary col-span-2 py-3" disabled={!ok}>Add</button>
        </div>
      </form>
    </div>
  );
}
