"use client";
import { useEffect, useMemo, useRef, useState } from "react";

type Option = { id: number; name: string; barcode: string | null };

/**
 * A type-to-search product chooser for forms. Typing filters the list by name
 * or barcode; scanning a barcode (which ends with Enter) picks that product.
 * The chosen id goes in a hidden input called `name`.
 */
export function ProductPicker({
  products,
  name = "productId",
  id = "productId",
  onChange,
  initial = null,
  required = true,
}: {
  products: Option[];
  name?: string;
  id?: string;
  /** Called with the chosen product's id, or null when the choice is cleared. */
  onChange?: (id: number | null) => void;
  initial?: Option | null;
  required?: boolean;
}) {
  const [query, setQuery] = useState(initial?.name ?? "");
  const [chosen, setChosen] = useState<Option | null>(initial);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  const listRef = useRef<HTMLUListElement>(null);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 50);
    const words = q.split(/\s+/);
    return products
      .filter((p) => p.barcode === query.trim() || words.every((w) => p.name.toLowerCase().includes(w)))
      .slice(0, 50);
  }, [products, query]);

  // The form clears itself after a save; clear the picker with it.
  useEffect(() => {
    const form = box.current?.form;
    if (!form) return;
    const onReset = () => {
      setQuery("");
      setChosen(null);
      setOpen(false);
      onChangeRef.current?.(null);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  useEffect(() => {
    listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function pick(p: Option) {
    setChosen(p);
    setQuery(p.name);
    onChange?.(p.id);
    setOpen(false);
    box.current?.setCustomValidity("");
  }

  return (
    <div className="relative">
      <input type="hidden" name={name} value={chosen?.id ?? ""} />
      <input
        ref={box}
        id={id}
        className="input"
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        autoComplete="off"
        placeholder="Type a name or scan a barcode"
        value={query}
        required={required}
        onChange={(e) => {
          setQuery(e.target.value);
          if (chosen) onChange?.(null);
          setChosen(null);
          setOpen(true);
          setActive(0);
          e.target.setCustomValidity(e.target.value ? "Choose a product from the list." : "");
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onInvalid={(e) => e.currentTarget.setCustomValidity("Choose a product from the list.")}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, matches.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Escape") {
            setOpen(false);
          } else if (e.key === "Enter" && open && matches.length && !chosen) {
            // Enter picks instead of submitting, so a scanner doesn't save an empty form.
            e.preventDefault();
            const exact = products.find((p) => p.barcode && p.barcode === query.trim());
            pick(exact ?? matches[active] ?? matches[0]);
          }
        }}
      />
      {chosen === null && query && !open && (
        <p className="mt-1 text-xs text-amber-700">Pick a product from the list.</p>
      )}
      {open && !chosen && (
        <ul
          ref={listRef}
          id={`${id}-list`}
          role="listbox"
          className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg"
        >
          {matches.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === active}
              className={`cursor-pointer px-3 py-2 ${i === active ? "bg-teal-50 text-teal-900" : "hover:bg-slate-50"}`}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseEnter={() => setActive(i)}
            >
              {p.name}
              {p.barcode && <span className="ml-2 font-mono text-xs text-slate-400">{p.barcode}</span>}
            </li>
          ))}
          {matches.length === 0 && <li className="px-3 py-2 text-slate-500">No product matches “{query}”.</li>}
        </ul>
      )}
    </div>
  );
}
