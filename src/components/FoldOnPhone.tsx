"use client";
import { useState } from "react";

/**
 * A card that is always open on big screens. On phones it is folded into one
 * big button at the top of the page, and opens when tapped, so forms don't
 * sit under a long list.
 */
export function FoldOnPhone({ title, button, children }: { title: string; button: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className={`card ${open ? "max-lg:col-span-2" : "max-lg:border-0 max-lg:bg-transparent max-lg:p-0 max-lg:shadow-none"}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={`w-full lg:hidden ${open ? "mb-3 flex items-center justify-between text-left font-semibold" : "btn-secondary py-3 text-base"}`}
      >
        {open ? (
          <>
            {title} <span className="text-sm font-normal text-slate-500">Close ✕</span>
          </>
        ) : (
          button
        )}
      </button>
      <h2 className="mb-3 hidden font-semibold lg:block">{title}</h2>
      <div className={open ? "" : "hidden lg:block"}>{children}</div>
    </section>
  );
}
