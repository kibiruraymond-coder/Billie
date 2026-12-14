"use client";
import { startTransition, useActionState, useRef, useState } from "react";
import { deleteProductsAction } from "@/app/dashboard/products/actions";

/**
 * Wraps the products table: tick products, then delete them together.
 * Products that were sold before are hidden rather than erased, so receipts stay right.
 */
export function ProductDeleteForm({ children }: { children: React.ReactNode }) {
  const [state, action, pending] = useActionState(deleteProductsAction, undefined);
  const [count, setCount] = useState(0);
  const [all, setAll] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  const boxes = () => [...(ref.current?.querySelectorAll<HTMLInputElement>('input[name="ids"]') ?? [])];
  const recount = () => {
    const b = boxes();
    const n = b.filter((x) => x.checked).length;
    setCount(n);
    setAll(n > 0 && n === b.length);
  };

  return (
    <form
      ref={ref}
      onChange={recount}
      onSubmit={(e) => {
        e.preventDefault();
        if (!count || !window.confirm(`Delete ${count} product${count === 1 ? "" : "s"}? They will disappear from the till and the products list.`)) return;
        const fd = new FormData(e.currentTarget);
        startTransition(() => {
          action(fd);
          setCount(0);
          setAll(false);
        });
      }}
    >
      {state?.error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{state.error}</p>}
      {state?.ok && <p className="mb-3 rounded-lg bg-teal-50 px-3 py-2 text-sm text-teal-800" role="status">{state.ok}</p>}
      <div className="mb-2 flex items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            aria-label="Tick all products"
            checked={all}
            onChange={(e) => {
              boxes().forEach((b) => (b.checked = e.target.checked));
              recount();
            }}
          />
          Tick all
        </label>
        <button type="submit" className="rounded-lg bg-red-600 px-3 py-1.5 text-white hover:bg-red-700 disabled:opacity-40" disabled={!count || pending}>
          {pending ? "Deleting…" : `Delete ticked${count ? ` (${count})` : ""}`}
        </button>
      </div>
      {children}
    </form>
  );
}

/** Delete button on one product's edit page. */
export function DeleteOneProduct({ id, name }: { id: number; name: string }) {
  const [state, action, pending] = useActionState(deleteProductsAction, undefined);
  return (
    <form
      className="mt-8 border-t border-slate-200 pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!window.confirm(`Delete ${name}? It will disappear from the till and the products list.`)) return;
        const fd = new FormData(e.currentTarget);
        startTransition(() => action(fd));
      }}
    >
      <input type="hidden" name="ids" value={id} />
      <input type="hidden" name="from" value="edit" />
      {state?.error && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{state.error}</p>}
      <button type="submit" className="rounded-lg border border-red-300 px-3 py-2 text-sm text-red-700 hover:bg-red-50" disabled={pending}>
        {pending ? "Deleting…" : "Delete this product"}
      </button>
      <p className="mt-2 text-xs text-slate-500">Old receipts and reports keep showing it. Just want to stop selling it for a while? Untick &quot;Show on the till&quot; instead.</p>
    </form>
  );
}
