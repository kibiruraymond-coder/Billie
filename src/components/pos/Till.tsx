"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { lockTill, syncOfflineSales, tillPayments } from "@/app/pos/actions";
import { announcePayment, isSoundOn, markHeard, setSoundOn, subscribeSound } from "@/lib/chime";
import { addToCart, cartTotal, setQuantity, type CartLine } from "@/lib/cart";
import { formatKes, formatQty, isMeasured, lineTotal, roundQty, unitShort } from "@/lib/money";
import { parkFailed, readQueue, removeFromQueue } from "@/lib/offline-queue";
import { markUpdated, serverVersion, takeCartAfterUpdate } from "@/lib/app-update";
import { PayDialog, type Done } from "./PayDialog";
import { RecentSales } from "./RecentSales";
import { DoneDialog } from "./DoneDialog";
import { CloseTill } from "./CloseTill";
import { StockList } from "./StockList";
import { MeasureDialog } from "./MeasureDialog";

type Product = {
  id: number;
  name: string;
  barcode: string | null;
  priceCents: number;
  unit: "piece" | "kg" | "litre" | "pack";
  category: string | null;
  stock: number | null;
  /** Low stock warning level set by the owner. */
  low: number;
};

export function Till({
  shopName,
  seller,
  products,
  mpesaEnabled,
  cashierCanVoid,
  tillPay,
  tillNumber = null,
  receiptHeader,
  billingNotice = null,
}: {
  shopName: string;
  seller: { name: string; role: string };
  products: Product[];
  mpesaEnabled: boolean;
  cashierCanVoid: boolean;
  tillPay: { number: string | null; problem: string | null } | null;
  tillNumber?: string | null;
  receiptHeader: { name: string; location: string | null; phone: string | null; kraPin: string | null; footer: string | null };
  /** Shown above the till when the shop's Billie subscription is due or overdue. */
  billingNotice?: string | null;
}) {
  const [cart, setCart] = useState<CartLine[]>([]);
  /** Loose item (kg / litre) waiting for the cashier to say how much. */
  const [measuring, setMeasuring] = useState<Product | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  /** Phones: the cart is a full-screen panel opened from the bar at the bottom. */
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [lastCart, setLastCart] = useState<CartLine[]>([]);
  const [showRecent, setShowRecent] = useState(false);
  const [closing, setClosing] = useState(false);
  const [queued, setQueued] = useState(0);
  const [online, setOnline] = useState(true);
  const [showStock, setShowStock] = useState(false);
  const sound = useSyncExternalStore(subscribeSound, isSoundOn, () => true);
  const [arrived, setArrived] = useState<string | null>(null);

  // After Billie reloaded itself for an update, put the cart back.
  useEffect(() => {
    // sessionStorage exists only in the browser, so this runs after the first render.
    const t = setTimeout(() => {
      const saved = takeCartAfterUpdate();
      if (saved) {
        setCart(saved);
        setFlash("Billie was just updated. The items are still in the cart: take payment again.");
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // When Billie is updated on the server, reload to the new version while the till is idle,
  // so sales never fail on an old page. A sale in progress is left alone until it is done.
  const [updateWaiting, setUpdateWaiting] = useState(false);
  useEffect(() => {
    let mine: string | null = null;
    const check = async () => {
      const v = await serverVersion();
      if (!v) return;
      if (mine === null) mine = v;
      else if (v !== mine) setUpdateWaiting(true);
    };
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (updateWaiting && cart.length === 0 && !paying && !done && !closing) {
      markUpdated();
      window.location.reload();
    }
  }, [updateWaiting, cart.length, paying, done, closing]);

  // Payments made straight to the till: chime as soon as one arrives, whatever screen is open.
  useEffect(() => {
    if (!tillPay) return;
    let alive = true;
    let first = true;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      try {
        const rows = await tillPayments();
        if (!alive) return;
        if (first) {
          // Payments from before the till was opened: no sound.
          markHeard(rows.map((r) => `c2b:${r.id}`));
          first = false;
          return;
        }
        for (const r of [...rows].reverse()) {
          if (announcePayment(`c2b:${r.id}`)) {
            setArrived(`${formatKes(r.amountCents)} received${r.who ? ` from ${r.who}` : ""}`);
            clearTimeout(hide);
            hide = setTimeout(() => setArrived(null), 8000);
          }
        }
      } catch {
        // offline: try again later
      }
    };
    check();
    const t = setInterval(check, 5000);
    return () => { alive = false; clearInterval(t); clearTimeout(hide); };
  }, [tillPay]);

  // Send sales made offline as soon as the connection is back.
  const sync = useCallback(async () => {
    const q = readQueue();
    setQueued(q.length);
    if (!q.length || !navigator.onLine) return;
    try {
      const r = await syncOfflineSales(
        q.map((s) => ({ clientId: s.clientId, createdAt: s.createdAt, lines: s.lines, payment: s.payment })),
      );
      if (r.ok) {
        removeFromQueue(r.synced);
        if (r.failed?.length) parkFailed(r.failed.map((f) => f.clientId));
        if (r.failed?.length) setFlash(`${r.failed.length} offline sale(s) could not be saved: ${r.failed[0].error}`);
      }
    } catch {
      // still offline
    }
    setQueued(readQueue().length);
  }, []);

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  useEffect(() => {
    const update = () => { setOnline(navigator.onLine); if (navigator.onLine) sync(); };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const t = setInterval(sync, 30_000);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); clearInterval(t); };
  }, [sync]);
  const searchRef = useRef<HTMLInputElement>(null);
  /**
   * Keep the search box ready for the barcode scanner on computers and
   * tablets. On phones that would pop the keyboard up over the products after
   * every tap, so there the cashier taps the box when they want to type.
   */
  const focusSearch = useCallback(() => {
    if (window.matchMedia("(min-width: 768px), (pointer: fine)").matches) searchRef.current?.focus();
  }, []);
  useEffect(focusSearch, [focusSearch]);
  /** Changes on every item added, to make the cart count on phones pop. */
  const [bump, setBump] = useState(0);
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

  function add(p: Product, qty?: number) {
    setQuery("");
    setFlash(null);
    if (qty === undefined && isMeasured(p.unit)) {
      setMeasuring(p);
      return;
    }
    setMeasuring(null);
    setCart((c) => addToCart(c, { productId: p.id, name: p.name, unitPriceCents: p.priceCents, unit: p.unit }, qty ?? 1));
    setBump((b) => b + 1);
    focusSearch();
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

  function finish(d: Done) {
    setLastCart(cart);
    setDone(d);
    if (d.offline) setQueued(readQueue().length);
  }

  function newSale() {
    setCart([]);
    setDone(null);
    setPaying(false);
    setCartOpen(false);
    if (navigator.onLine) router.refresh(); // pick up new stock levels
    setTimeout(focusSearch, 0);
  }

  return (
    <div className="flex h-dvh flex-col bg-slate-100">
      <header className="no-print relative flex items-center gap-3 bg-teal-800 px-4 py-2 text-white">
        <span className="text-lg font-bold">Billie</span>
        <span className="hidden text-sm text-teal-100 sm:inline">{shopName}</span>
        {!online && <span className="rounded bg-amber-500 px-2 py-0.5 text-xs font-semibold text-black">Offline</span>}
        {queued > 0 && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-900">{queued} <span className="hidden sm:inline">sale{queued > 1 ? "s" : ""} waiting to sync</span><span className="sm:hidden">to sync</span></span>}
        <span className="ml-auto min-w-0 truncate text-sm"><span className="hidden sm:inline">Selling: </span><b>{seller.name}</b></span>
        {/* Big screens: every button in the bar. */}
        <div className="hidden items-center gap-3 md:flex">
          <button
            type="button"
            onClick={() => setSoundOn(!sound)}
            className="rounded bg-teal-700 px-3 py-1 text-sm hover:bg-teal-600"
            title="Play a sound when an M-Pesa payment arrives"
            aria-pressed={sound}
          >
            {sound ? "🔔 Sound on" : "🔕 Sound off"}
          </button>
          <button type="button" onClick={() => setShowStock(true)} className="rounded bg-teal-700 px-3 py-1 text-sm hover:bg-teal-600">Stock</button>
          <button type="button" onClick={() => setShowRecent(true)} className="rounded bg-teal-700 px-3 py-1 text-sm hover:bg-teal-600">Recent</button>
          {seller.role === "owner" && (
            <Link href="/dashboard" className="rounded bg-teal-700 px-3 py-1 text-sm hover:bg-teal-600">Dashboard</Link>
          )}
          <form action={lockTill}>
            <button className="rounded bg-teal-700 px-3 py-1 text-sm hover:bg-teal-600" type="submit" title="Lock for a short break. Your till stays open.">Lock</button>
          </form>
          <button type="button" onClick={() => setClosing(true)} className="rounded bg-amber-500 px-3 py-1 text-sm font-semibold text-black hover:bg-amber-400">Close till</button>
        </div>
        {/* Phones: one menu button, so the bar never runs off the screen. */}
        <button
          type="button"
          className="shrink-0 rounded bg-teal-700 px-3 py-1.5 text-sm font-semibold hover:bg-teal-600 md:hidden"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((o) => !o)}
        >
          Menu ▾
        </button>
        {menuOpen && (
          <>
            <button type="button" aria-label="Close menu" className="fixed inset-0 z-30 cursor-default md:hidden" onClick={() => setMenuOpen(false)} />
            <div role="menu" className="absolute right-2 top-full z-40 mt-1 w-56 overflow-hidden rounded-xl bg-white text-slate-800 shadow-xl ring-1 ring-black/5 md:hidden">
              <MenuItem onClick={() => { setMenuOpen(false); setShowStock(true); }}>📦 Stock</MenuItem>
              <MenuItem onClick={() => { setMenuOpen(false); setShowRecent(true); }}>🧾 Recent sales</MenuItem>
              <MenuItem onClick={() => setSoundOn(!sound)}>{sound ? "🔔 Payment sound: on" : "🔕 Payment sound: off"}</MenuItem>
              {seller.role === "owner" && (
                <Link role="menuitem" href="/dashboard" className="block border-t border-slate-100 px-4 py-3 text-left hover:bg-slate-50">📊 Dashboard</Link>
              )}
              <form action={lockTill}>
                <button role="menuitem" type="submit" className="block w-full border-t border-slate-100 px-4 py-3 text-left hover:bg-slate-50">🔒 Lock (short break)</button>
              </form>
              <button role="menuitem" type="button" onClick={() => { setMenuOpen(false); setClosing(true); }} className="block w-full border-t border-slate-100 bg-amber-50 px-4 py-3 text-left font-semibold text-amber-900 hover:bg-amber-100">
                Close till
              </button>
            </div>
          </>
        )}
      </header>
      {arrived && (
        <div className="no-print bg-teal-600 px-4 py-1.5 text-center text-sm font-semibold text-white" role="status">
          M-Pesa: {arrived}
        </div>
      )}
      {billingNotice && (
        <div className="no-print bg-amber-100 px-4 py-1.5 text-center text-sm text-amber-900" role="status">{billingNotice}</div>
      )}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Products */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col p-3">
          <input
            ref={searchRef}
            type="search"
            enterKeyHint="go"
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
          <div className="mt-2 grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {shown.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => add(p)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-left shadow-sm hover:border-teal-600 active:bg-teal-50"
              >
                <div className="line-clamp-2 text-sm font-medium">{p.name}</div>
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="font-semibold text-teal-800">{formatKes(p.priceCents)}</span>
                  {p.stock !== null && (
                    <span className={`text-xs ${p.stock <= 0 ? "text-red-600" : "text-slate-500"}`}>{formatQty(p.stock, p.unit)} left</span>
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
        {/* Phones: the cart opens over the products from the bar at the bottom. Big screens: always beside them. */}
        <aside
          className={`${cartOpen ? "fixed inset-0 z-20 flex" : "hidden"} w-full shrink-0 flex-col bg-white md:static md:z-auto md:flex md:w-96 md:border-l md:border-slate-200`}
          aria-label="Cart"
        >
          <div className="flex items-center justify-between border-b border-slate-200 bg-teal-800 px-4 py-3 text-white md:hidden">
            <span className="font-semibold">Cart · {itemCount(cart)}</span>
            <button type="button" className="rounded bg-teal-700 px-3 py-1.5 text-sm font-semibold" onClick={() => setCartOpen(false)}>
              + Add more items
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3">
            {cart.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">Scan or tap items to add them.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {cart.map((l) => (
                  <li key={l.productId} className="flex items-center gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-sm font-medium md:truncate">{l.name}</div>
                      <div className="text-xs text-slate-500">{formatKes(l.unitPriceCents)}{l.unit !== "piece" ? ` / ${l.unit}` : ""}</div>
                    </div>
                    <div className="flex items-center">
                      <QtyBtn label={`Less ${l.name}`} onClick={() => setCart((c) => setQuantity(c, l.productId, stepDown(l)))}>−</QtyBtn>
                      <QtyInput line={l} onChange={(v) => setCart((c) => setQuantity(c, l.productId, v))} />
                      <QtyBtn label={`More ${l.name}`} onClick={() => setCart((c) => setQuantity(c, l.productId, roundQty(l.quantity + step(l))))}>+</QtyBtn>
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
          <div className="border-t border-slate-200 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="mb-3 flex items-baseline justify-between">
              <span className="text-slate-600">Total</span>
              <span className="text-3xl font-bold">{formatKes(total)}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button type="button" className="btn-secondary" disabled={!cart.length} onClick={() => { setCart([]); setCartOpen(false); }}>Clear</button>
              <button type="button" className="btn-primary col-span-2 py-3 text-lg" disabled={!cart.length} onClick={() => setPaying(true)}>
                Pay
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Phones: cart summary bar. Tap it to see the cart, or Pay straight away. */}
      {!cartOpen && (
        <div className="no-print flex items-center gap-2 border-t border-slate-200 bg-white p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-2px_8px_rgba(0,0,0,0.06)] md:hidden">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-1 text-left active:bg-slate-100"
            onClick={() => setCartOpen(true)}
            aria-label={`Open cart, ${itemCount(cart)}`}
          >
            <span key={bump} className={`flex h-10 min-w-10 items-center justify-center rounded-full px-2 text-sm font-bold ${cart.length ? "animate-[pop_0.3s_ease-out] bg-teal-700 text-white" : "bg-slate-200 text-slate-500"}`}>
              {cart.length}
            </span>
            <span className="min-w-0">
              <span className="block text-xs text-slate-500">{cart.length ? "View cart ▴" : "Cart is empty"}</span>
              <span className="block truncate text-xl font-bold">{formatKes(total)}</span>
            </span>
          </button>
          <button type="button" className="btn-primary px-8 py-3 text-lg" disabled={!cart.length} onClick={() => setPaying(true)}>
            Pay
          </button>
        </div>
      )}

      {measuring && (measuring.unit === "kg" || measuring.unit === "litre") && (
        <MeasureDialog
          name={measuring.name}
          unit={measuring.unit}
          priceCents={measuring.priceCents}
          onAdd={(q) => add(measuring, q)}
          onCancel={() => { setMeasuring(null); focusSearch(); }}
        />
      )}
      {paying && !done && (
        <PayDialog
          totalCents={total}
          cart={cart}
          mpesaEnabled={mpesaEnabled}
          tillPay={tillPay}
          tillNumber={tillNumber}
          onCancel={() => { setPaying(false); focusSearch(); }}
          onDone={finish}
        />
      )}
      {done && <DoneDialog result={done} cart={lastCart} seller={seller.name} header={receiptHeader} onNext={newSale} />}
      {showStock && <StockList products={products} onClose={() => { setShowStock(false); focusSearch(); }} />}
      {closing && <CloseTill queued={queued} onCancel={() => setClosing(false)} />}
      {showRecent && <RecentSales ownShiftOnly={seller.role === "cashier"} canVoid={seller.role !== "cashier" || cashierCanVoid} onClose={() => { setShowRecent(false); router.refresh(); }} />}
    </div>
  );
}

function MenuItem({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button role="menuitem" type="button" onClick={onClick} className="block w-full border-t border-slate-100 px-4 py-3 text-left first:border-t-0 hover:bg-slate-50">
      {children}
    </button>
  );
}

function itemCount(cart: CartLine[]) {
  return cart.length === 1 ? "1 item" : `${cart.length} items`;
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

/** Loose goods (kg / litre) step by half a unit; everything else by one. */
function step(l: CartLine) {
  return isMeasured(l.unit) ? 0.5 : 1;
}

/** One step down, but never removes a loose item by accident (× removes it). */
function stepDown(l: CartLine) {
  const next = roundQty(l.quantity - step(l));
  if (isMeasured(l.unit) && next <= 0) return l.quantity;
  return next;
}

/**
 * Quantity box that lets the cashier type decimals like "0.5" one key at a
 * time. What they type is kept as text while they type; the cart only changes
 * when it reads as a number above zero.
 */
function QtyInput({ line, onChange }: { line: CartLine; onChange: (qty: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const u = unitShort(line.unit);
  return (
    <div className="relative">
      <input
        className={`${u ? "w-16 pr-5" : "w-14"} rounded border border-slate-200 px-1 py-1 text-center text-sm`}
        inputMode="decimal"
        aria-label={`Quantity of ${line.name}`}
        value={draft ?? String(line.quantity)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const t = e.target.value.replace(",", ".");
          if (!/^\d*\.?\d*$/.test(t)) return;
          setDraft(t);
          const v = Number(t);
          if (t !== "" && t !== "." && Number.isFinite(v) && v > 0) onChange(roundQty(v) || 0.001);
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      />
      {u && <span className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">{u}</span>}
    </div>
  );
}
