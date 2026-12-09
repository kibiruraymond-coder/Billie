"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, useTransition } from "react";
import { completeCashSale, lockTill, type SaleResult } from "@/app/pos/actions";
import { addToCart, cartTotal, setQuantity, type CartLine } from "@/lib/cart";
import { formatKes, lineTotal, toCents } from "@/lib/money";

type Product = {
  id: number;
  name: string;
  barcode: string | null;
  priceCents: number;
  unit: "piece" | "kg" | "litre" | "pack";
  category: string | null;
  stock: number | null;
};

export function Till({
  shopName,
  seller,
  products,
}: {
  shopName: string;
  seller: { name: string; role: string };
  products: Product[];
}) {
  const [cart, setCart] = useState<CartLine[]>([]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [done, setDone] = useState<Extract<SaleResult, { ok: true }> | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  const byBarcode = useMemo(() => new Map(products.filter((p) => p.barcode).map((p) => [p.barcode!, p])), [products]);
  const categories = useMemo(
    () => [...new Set(products.map((p) => p.category).filter((c): c is string => !!c))].sort(),
    [products],
  );
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter(
      (p) =>
        (!category || p.category === category) &&
        (!q || p.name.toLowerCase().includes(q) || p.barcode === q),
    );
  }, [products, query, category]);
  const total = cartTotal(cart);

  function add(p: Product) {
    setCart((c) => addToCart(c, { productId: p.id, name: p.name, unitPriceCents: p.priceCents, unit: p.unit }));
    setQuery("");
    setFlash(null);
    searchRef.current?.focus();
  }

  // Barcode scanners type the code then press Enter.
  function onSearchEnter() {
    const code = query.trim();
    if (!code) {
      if (cart.length) setPaying(true);
      return;
    }
    const hit = byBarcode.get(code) ?? (shown.length === 1 ? shown[0] : undefined);
    if (hit) add(hit);
    else setFlash(`No product with barcode or name "${code}"`);
  }

  function newSale() {
    setCart([]);
    setDone(null);
    setPaying(false);
    router.refresh(); // pick up new stock levels
    setTimeout(() => searchRef.current?.focus(), 0);
  }

  return (
    <div className="flex h-screen flex-col bg-slate-100">
      <header className="no-print flex items-center gap-3 bg-teal-800 px-4 py-2 text-white">
        <span className="text-lg font-bold">Billie</span>
        <span className="hidden text-sm text-teal-100 sm:inline">{shopName}</span>
        <span className="ml-auto text-sm">Selling: <b>{seller.name}</b></span>
        {seller.role === "owner" && (
          <Link href="/dashboard" className="rounded bg-teal-700 px-3 py-1 text-sm hover:bg-teal-600">Dashboard</Link>
        )}
        <form action={lockTill}>
          <button className="rounded bg-teal-700 px-3 py-1 text-sm hover:bg-teal-600" type="submit">Lock</button>
        </form>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Products */}
        <section className="flex min-h-0 flex-1 flex-col p-3">
          <input
            ref={searchRef}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onSearchEnter();
              }
            }}
            placeholder="Scan a barcode or type a product name"
            className="input text-lg"
            aria-label="Scan or search"
          />
          {flash && <p className="mt-2 rounded bg-amber-50 px-3 py-1 text-sm text-amber-800">{flash}</p>}
          {categories.length > 0 && (
            <div className="mt-2 flex gap-1 overflow-x-auto pb-1">
              <Chip active={!category} onClick={() => setCategory(null)}>All</Chip>
              {categories.map((c) => (
                <Chip key={c} active={category === c} onClick={() => setCategory(c)}>{c}</Chip>
              ))}
            </div>
          )}
          <div className="mt-2 grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 lg:grid-cols-4">
            {shown.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => add(p)}
                className="rounded-lg border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-teal-600 active:bg-teal-50"
              >
                <div className="line-clamp-2 text-sm font-medium">{p.name}</div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="font-semibold text-teal-800">{formatKes(p.priceCents)}</span>
                  {p.stock !== null && (
                    <span className={`text-xs ${p.stock <= 0 ? "text-red-600" : "text-slate-500"}`}>{p.stock} left</span>
                  )}
                </div>
              </button>
            ))}
            {shown.length === 0 && (
              <p className="col-span-full p-6 text-center text-sm text-slate-500">
                {products.length === 0 ? "No products yet. The owner can add them in the dashboard." : "No matching products."}
              </p>
            )}
          </div>
        </section>

        {/* Cart */}
        <aside className="flex max-h-[50vh] w-full flex-col border-t border-slate-200 bg-white md:max-h-none md:w-96 md:border-l md:border-t-0">
          <div className="flex-1 overflow-y-auto p-3">
            {cart.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">Scan or tap items to add them.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {cart.map((l) => (
                  <li key={l.productId} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{l.name}</div>
                      <div className="text-xs text-slate-500">{formatKes(l.unitPriceCents)}{l.unit !== "piece" ? ` / ${l.unit}` : ""}</div>
                    </div>
                    <div className="flex items-center">
                      <QtyBtn label={`Less ${l.name}`} onClick={() => setCart((c) => setQuantity(c, l.productId, l.quantity - 1))}>−</QtyBtn>
                      <input
                        className="w-14 rounded border border-slate-200 px-1 py-1 text-center text-sm"
                        inputMode="decimal"
                        aria-label={`Quantity of ${l.name}`}
                        value={l.quantity}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v >= 0) setCart((c) => setQuantity(c, l.productId, v || 0.001));
                        }}
                      />
                      <QtyBtn label={`More ${l.name}`} onClick={() => setCart((c) => setQuantity(c, l.productId, l.quantity + 1))}>+</QtyBtn>
                    </div>
                    <div className="w-24 text-right text-sm font-semibold">{formatKes(lineTotal(l.quantity, l.unitPriceCents))}</div>
                    <button
                      type="button"
                      aria-label={`Remove ${l.name}`}
                      className="px-1 text-slate-400 hover:text-red-600"
                      onClick={() => setCart((c) => setQuantity(c, l.productId, 0))}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="border-t border-slate-200 p-3">
            <div className="mb-3 flex items-baseline justify-between">
              <span className="text-slate-600">Total</span>
              <span className="text-3xl font-bold">{formatKes(total)}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" className="btn-secondary" disabled={!cart.length} onClick={() => setCart([])}>Clear</button>
              <button type="button" className="btn-primary col-span-2 py-3 text-lg" disabled={!cart.length} onClick={() => setPaying(true)}>
                Pay
              </button>
            </div>
          </div>
        </aside>
      </div>

      {paying && !done && (
        <PayDialog
          totalCents={total}
          cart={cart}
          onCancel={() => { setPaying(false); searchRef.current?.focus(); }}
          onDone={setDone}
        />
      )}
      {done && <DoneDialog result={done} onNext={newSale} />}
    </div>
  );
}

function PayDialog({
  totalCents,
  cart,
  onCancel,
  onDone,
}: {
  totalCents: number;
  cart: CartLine[];
  onCancel: () => void;
  onDone: (r: Extract<SaleResult, { ok: true }>) => void;
}) {
  const [given, setGiven] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const givenCents = given ? toCents(given) : totalCents;
  const change = givenCents - totalCents;
  const quick = [...new Set([totalCents, ...[50, 100, 200, 500, 1000, 2000].map((n) => n * 100).filter((n) => n > totalCents)])].slice(0, 4);

  function pay() {
    setError(null);
    start(async () => {
      const r = await completeCashSale({
        lines: cart.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        cashTenderedCents: givenCents,
      });
      if (r.ok) onDone(r);
      else setError(r.error);
    });
  }

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Take payment">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Cash payment</h2>
          <span className="text-2xl font-bold">{formatKes(totalCents)}</span>
        </div>
        <label className="label mt-4" htmlFor="given">Cash received (KES)</label>
        <input
          id="given"
          autoFocus
          className="input text-2xl"
          inputMode="decimal"
          value={given}
          placeholder={(totalCents / 100).toString()}
          onChange={(e) => setGiven(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && change >= 0 && !pending) pay();
            if (e.key === "Escape") onCancel();
          }}
        />
        <div className="mt-2 grid grid-cols-4 gap-2">
          {quick.map((c) => (
            <button key={c} type="button" className="btn-secondary px-1" onClick={() => setGiven((c / 100).toString())}>
              {c === totalCents ? "Exact" : (c / 100).toLocaleString("en-KE")}
            </button>
          ))}
        </div>
        <div className={`mt-4 rounded-lg p-3 text-center ${change >= 0 ? "bg-teal-50" : "bg-red-50"}`}>
          {change >= 0 ? (
            <>
              <div className="text-sm text-slate-600">Change to give</div>
              <div className="text-3xl font-bold text-teal-800">{formatKes(change)}</div>
            </>
          ) : (
            <div className="font-semibold text-red-700">{formatKes(-change)} short</div>
          )}
        </div>
        {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
        <p className="mt-3 text-center text-xs text-slate-500">M-Pesa payments are coming in the next update.</p>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={pending}>Back</button>
          <button type="button" className="btn-primary col-span-2 py-3 text-lg" onClick={pay} disabled={change < 0 || pending}>
            {pending ? "Saving…" : "Complete sale"}
          </button>
        </div>
      </div>
    </div>
  );
}

function DoneDialog({ result, onNext }: { result: Extract<SaleResult, { ok: true }>; onNext: () => void }) {
  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Sale complete">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
        <div className="text-sm text-slate-500">Receipt #{result.receiptNo}</div>
        <div className="mt-2 text-lg font-semibold">Sale complete</div>
        <div className="mt-4 text-sm text-slate-600">Change</div>
        <div className="text-4xl font-bold text-teal-800">{formatKes(result.changeCents)}</div>
        <div className="mt-6 grid grid-cols-2 gap-2">
          <a className="btn-secondary py-3" href={`/pos/receipt/${result.saleId}?print=1`} target="_blank" rel="noopener">
            Print receipt
          </a>
          <button type="button" className="btn-primary py-3" autoFocus onClick={onNext}>New sale</button>
        </div>
      </div>
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`whitespace-nowrap rounded-full px-3 py-1 text-sm ${active ? "bg-teal-700 text-white" : "bg-white text-slate-700"}`}
    >
      {children}
    </button>
  );
}

function QtyBtn({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label: string }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="h-8 w-8 rounded bg-slate-100 text-lg hover:bg-slate-200">
      {children}
    </button>
  );
}
