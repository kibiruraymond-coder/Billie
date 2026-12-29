"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { checkMpesa, completeCashSale, completeManualMpesaSale, completeTillPaymentSale, startMpesa, tillPayments } from "@/app/pos/actions";
import type { CartLine } from "@/lib/cart";
import { formatKes, toCents } from "@/lib/money";
import { addToQueue, isNetworkError, newClientId } from "@/lib/offline-queue";
import { announcePayment } from "@/lib/chime";
import { shortPhone } from "@/lib/payer";
import { appWasUpdated, reloadKeepingCart } from "@/lib/app-update";

export type Done = {
  saleId: number | null; // null when saved offline
  receiptNo: number | null;
  totalCents: number;
  changeCents: number;
  method: "cash" | "mpesa";
  mpesaCode?: string | null;
  payerName?: string | null;
  /** Cash part of a split payment (the rest was M-Pesa). */
  cashCents?: number;
  offline?: boolean;
};

type Tab = "cash" | "prompt" | "till" | "code";

/** The message for a sale the server failed on, with the reason so it can be looked into. */
function saveFailed(e: unknown) {
  const why = e instanceof Error && e.message ? ` (${e.message.slice(0, 120)})` : "";
  return `The sale could not be saved. Reload the page (F5) and try again.${why}`;
}

export function PayDialog({
  totalCents,
  cart,
  mpesaEnabled,
  tillPay,
  tillNumber = null,
  onCancel,
  onDone,
}: {
  totalCents: number;
  cart: CartLine[];
  mpesaEnabled: boolean;
  /** Set when Safaricom sends Billie payments made straight to the till. */
  tillPay: { number: string | null; problem: string | null } | null;
  /** The shop's till or paybill number, shown even before till payments are connected. */
  tillNumber?: string | null;
  onCancel: () => void;
  onDone: (d: Done) => void;
}) {
  const [tab, setTab] = useState<Tab>("cash");
  const [error, setError] = useState<string | null>(null);
  // Split payment: the cash the customer gave first. M-Pesa pays the rest.
  const [cashPart, setCashPart] = useState(0);
  const lines = cart.map((l) => ({ productId: l.productId, quantity: l.quantity }));
  const split = cashPart > 0;
  // What M-Pesa has to cover: the whole total, or what's left after the cash.
  const mpesaCents = totalCents - cashPart;

  function startSplit(cash: number) {
    setCashPart(cash);
    setError(null);
    setTab(mpesaEnabled ? "prompt" : "till");
  }

  function saveOffline(payment: { method: "cash"; tenderedCents: number } | { method: "mpesa"; code: string; cashCents?: number }) {
    addToQueue({
      clientId: newClientId(),
      createdAt: new Date().toISOString(),
      lines: cart.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPriceCents: l.unitPriceCents, name: l.name })),
      totalCents,
      payment,
    });
    onDone({
      saleId: null,
      receiptNo: null,
      totalCents,
      changeCents: payment.method === "cash" ? payment.tenderedCents - totalCents : 0,
      method: payment.method,
      mpesaCode: payment.method === "mpesa" ? payment.code : null,
      cashCents: payment.method === "mpesa" ? payment.cashCents : undefined,
      offline: true,
    });
  }

  async function payByCode(code: string) {
    try {
      const r = await completeManualMpesaSale({ lines, code, cashCents: cashPart });
      if (r.ok) onDone({ ...r, method: "mpesa", mpesaCode: code.toUpperCase(), cashCents: cashPart });
      else setError(r.error);
    } catch (e) {
      if (appWasUpdated(e)) reloadKeepingCart(cart);
      else if (isNetworkError(e)) saveOffline({ method: "mpesa", code: code.toUpperCase(), cashCents: cashPart || undefined });
      else setError(saveFailed(e));
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Take payment">
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-h-[90vh] sm:rounded-2xl shadow-xl">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Take payment</h2>
          <span className="text-2xl font-bold">{formatKes(totalCents)}</span>
        </div>
        {split && (
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-teal-50 p-3 text-sm text-teal-900">
            <div className="flex-1">
              Cash received: <b>{formatKes(cashPart)}</b>
              <br />
              Left to pay by M-Pesa: <b className="text-lg">{formatKes(Math.ceil(mpesaCents / 100) * 100)}</b>
            </div>
            <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => { setCashPart(0); setTab("cash"); setError(null); }}>
              Change cash
            </button>
          </div>
        )}
        <div className={`mt-4 grid ${{ 2: "grid-cols-2", 3: "grid-cols-3", 4: "grid-cols-4" }[split ? 3 : 4]} gap-1 rounded-lg bg-slate-100 p-1 text-sm`} role="tablist">
          {!split && <TabBtn active={tab === "cash"} onClick={() => { setTab("cash"); setError(null); }}>Cash</TabBtn>}
          <TabBtn active={tab === "prompt"} onClick={() => { setTab("prompt"); setError(null); }}>M-Pesa prompt</TabBtn>
          {<TabBtn active={tab === "till"} onClick={() => { setTab("till"); setError(null); }}>Paid to till</TabBtn>}
          <TabBtn active={tab === "code"} onClick={() => { setTab("code"); setError(null); }}>M-Pesa code</TabBtn>
        </div>

        {tab === "cash" && (
          <CashPay totalCents={totalCents} onCancel={onCancel} setError={setError} onSplit={startSplit} pay={async (tendered) => {
            try {
              const r = await completeCashSale({ lines, cashTenderedCents: tendered });
              if (r.ok) onDone({ ...r, method: "cash" });
              else setError(r.error);
            } catch (e) {
              if (appWasUpdated(e)) reloadKeepingCart(cart);
              else if (isNetworkError(e)) saveOffline({ method: "cash", tenderedCents: tendered });
              else setError(saveFailed(e));
            }
          }} />
        )}
        {tab === "prompt" && (
          mpesaEnabled ? (
            <PromptPay totalCents={mpesaCents} cashCents={cashPart} lines={lines} onCancel={onCancel} setError={setError} onPaid={onDone} onAppUpdated={() => reloadKeepingCart(cart)} />
          ) : (
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              M-Pesa prompts are not set up for this shop. The owner can add them in Shop settings. Meanwhile, use the M-Pesa code tab.
            </p>
          )
        )}
        {tab === "till" && tillPay && (
          <TillPay totalCents={mpesaCents} tillNumber={tillPay.number} problem={tillPay.problem} onUseCode={() => { setTab("code"); setError(null); }} onCancel={onCancel} pay={async (paymentId) => {
            try {
              const r = await completeTillPaymentSale({ lines, paymentId, cashCents: cashPart });
              if (r.ok) onDone({ saleId: r.saleId, receiptNo: r.receiptNo, totalCents: r.totalCents, changeCents: 0, method: "mpesa", mpesaCode: r.mpesaCode, payerName: r.payerName, cashCents: cashPart });
              else setError(r.error);
            } catch (e) {
              if (appWasUpdated(e)) return reloadKeepingCart(cart);
              setError("No internet connection. Check the customer's M-Pesa message and use the M-Pesa code tab.");
            }
          }} />
        )}
        {tab === "till" && !tillPay && (
          <div className="mt-4">
            <p className="text-sm text-slate-600">
              Ask the customer to pay <b>{formatKes(Math.ceil(mpesaCents / 100) * 100)}</b>
              {tillNumber ? <> to till <b>{tillNumber}</b></> : " to your till"}. Their name appears here as soon as the money arrives.
            </p>
            <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">
              Till payments aren&apos;t connected yet (Shop settings › Connect till payments). Until then, use the <b>M-Pesa code</b> tab.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" className="btn-secondary" onClick={onCancel}>Back</button>
              <button type="button" className="btn-primary" onClick={() => { setTab("code"); setError(null); }}>Use M-Pesa code</button>
            </div>
          </div>
        )}
        {tab === "code" && (
          <CodePay totalCents={mpesaCents} onCancel={onCancel} pay={payByCode} />
        )}

        {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      </div>
    </div>
  );
}

function CashPay({
  totalCents,
  pay,
  onCancel,
  setError,
  onSplit,
}: {
  totalCents: number;
  pay: (t: number) => Promise<void>;
  onCancel: () => void;
  setError: (e: string | null) => void;
  /** The customer has less cash than the total and pays the rest by M-Pesa. */
  onSplit: (cashCents: number) => void;
}) {
  const [given, setGiven] = useState("");
  const [pending, start] = useTransition();
  const givenCents = given ? toCents(given) : totalCents;
  const change = givenCents - totalCents;
  const quick = [...new Set([totalCents, ...[50, 100, 200, 500, 1000, 2000].map((n) => n * 100).filter((n) => n > totalCents)])].slice(0, 4);
  const go = () => { setError(null); start(() => pay(givenCents)); };
  return (
    <>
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
          if (e.key === "Enter" && change >= 0 && !pending) go();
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
      {change < 0 && givenCents > 0 && (
        <button type="button" className="btn-primary mt-2 w-full py-3" disabled={pending} onClick={() => onSplit(givenCents)}>
          Pay the other {formatKes(Math.ceil(-change / 100) * 100)} by M-Pesa
        </button>
      )}
      <Actions onCancel={onCancel} pending={pending} disabled={change < 0} onGo={go} label="Complete sale" />
    </>
  );
}

function PromptPay({
  totalCents,
  cashCents,
  lines,
  onCancel,
  setError,
  onPaid,
  onAppUpdated,
}: {
  onAppUpdated: () => void;
  /** What M-Pesa must cover (the whole total, or what's left after cash). */
  totalCents: number;
  cashCents: number;
  lines: { productId: number; quantity: number }[];
  onCancel: () => void;
  setError: (e: string | null) => void;
  onPaid: (d: Done) => void;
}) {
  const [phone, setPhone] = useState("");
  const [sentPhone, setSentPhone] = useState("");
  const [requestId, setRequestId] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!requestId) return;
    let busy = false;
    timer.current = setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        const s = await checkMpesa(requestId);
        if (s.status === "paid") {
          clearInterval(timer.current!);
          announcePayment(`stk:${requestId}`);
          onPaid({ saleId: s.saleId, receiptNo: s.receiptNo, totalCents: s.totalCents, changeCents: 0, method: "mpesa", mpesaCode: s.mpesaCode, payerName: shortPhone(sentPhone), cashCents: s.cashCents });
        } else if (s.status === "failed") {
          clearInterval(timer.current!);
          setRequestId(null);
          setError(s.message);
        }
      } catch {
        // network blip: keep polling
      } finally {
        busy = false;
      }
    }, 3000);
    return () => clearInterval(timer.current!);
  }, [requestId, sentPhone, onPaid, setError]);

  const send = () => {
    setError(null);
    start(async () => {
      try {
        const r = await startMpesa({ lines, phone, cashCents });
        if (r.ok) {
          setSentPhone(phone);
          setRequestId(r.requestId);
        }
        else setError(r.error);
      } catch (e) {
        if (appWasUpdated(e)) return onAppUpdated();
        setError("No internet connection. Ask the customer to pay to the till, then use the M-Pesa code tab.");
      }
    });
  };

  if (requestId) {
    return (
      <div className="mt-6 text-center">
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-teal-200 border-t-teal-700" aria-hidden />
        <p className="mt-4 font-semibold">Waiting for the customer to enter their M-Pesa PIN…</p>
        <p className="mt-1 text-sm text-slate-500">The sale completes on its own once they pay {formatKes(Math.ceil(totalCents / 100) * 100)}.</p>
        <button type="button" className="btn-secondary mt-6" onClick={() => { setRequestId(null); onCancel(); }}>
          Stop waiting
        </button>
      </div>
    );
  }
  return (
    <>
      <label className="label mt-4" htmlFor="phone">Customer&apos;s M-Pesa number</label>
      <input
        id="phone"
        autoFocus
        className="input text-2xl"
        inputMode="tel"
        placeholder="0712 345 678"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !pending) send(); if (e.key === "Escape") onCancel(); }}
      />
      <p className="mt-2 text-sm text-slate-500">A payment prompt pops up on their phone.</p>
      <Actions onCancel={onCancel} pending={pending} disabled={phone.replace(/\D/g, "").length < 9} onGo={send} label="Send prompt" />
    </>
  );
}

type TillPayment = Awaited<ReturnType<typeof tillPayments>>[number];

/**
 * The customer pays to the till from their own phone. Safaricom tells Billie, and the
 * payment shows here with their name; the cashier taps it to finish the sale.
 */
function TillPay({ totalCents, tillNumber, problem, onUseCode, pay, onCancel }: { totalCents: number; tillNumber: string | null; problem: string | null; onUseCode: () => void; pay: (id: number) => Promise<void>; onCancel: () => void }) {
  const [rows, setRows] = useState<TillPayment[] | null>(null);
  const [pending, start] = useTransition();
  const [openedAt] = useState(() => Date.now());
  const due = Math.ceil(totalCents / 100) * 100;

  useEffect(() => {
    let alive = true;
    const load = () =>
      tillPayments()
        .then((r) => {
          if (!alive) return;
          for (const p of r) if (new Date(p.createdAt).getTime() > openedAt - 5_000) announcePayment(`c2b:${p.id}`);
          setRows(r);
        })
        .catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => { alive = false; clearInterval(t); };
  }, [openedAt]);

  // Unused payments for the right amount that arrived after this screen opened (with 2 minutes' grace) come first.
  const fresh = (r: TillPayment) => new Date(r.createdAt).getTime() > openedAt - 120_000;
  const unused = (rows ?? []).filter((r) => !r.used);
  const matches = unused.filter((r) => r.amountCents === due && fresh(r));
  const lastHour = unused.filter((r) => !matches.includes(r) && new Date(r.createdAt).getTime() > openedAt - 3600_000);
  const [search, setSearch] = useState<string | null>(null);
  const found = search === null ? [] : searchPayments(rows ?? [], search);

  const Row = ({ r, best }: { r: TillPayment; best?: boolean }) => {
    const enough = r.amountCents >= due;
    return (
      <li className={`flex items-center gap-3 rounded-lg border p-3 ${best ? "border-teal-600 bg-teal-50" : "border-slate-200"} ${r.used ? "opacity-60" : ""}`}>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{r.who || "Name not given"}</div>
          <div className="text-xs text-slate-500">{r.transId} · {formatTime(r.createdAt)}</div>
        </div>
        <div className="text-right font-semibold">{formatKes(r.amountCents)}</div>
        {r.used ? (
          <span className="w-20 text-right text-xs text-slate-500">Used{r.receiptNo ? ` on #${r.receiptNo}` : ""}</span>
        ) : (
          <button type="button" className={best ? "btn-primary" : "btn-secondary"} disabled={!enough || pending} onClick={() => start(() => pay(r.id))}
            title={enough ? "Use this payment" : "Less than the total"}>
            {pending ? "…" : "Use"}
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="mt-4">
      <p className="text-sm text-slate-600">
        Ask the customer to pay <b>{formatKes(due)}</b>{tillNumber ? <> to till <b>{tillNumber}</b></> : " to your till"}. Their name (or number) appears here as soon as the money arrives. No need to press anything.
      </p>
      {rows === null ? (
        <p className="mt-4 text-sm text-slate-500">Loading…</p>
      ) : (
        <>
          {problem && matches.length === 0 && (
            <div className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">
              {problem} The owner can fix this in Shop settings › Connect again. Until then, check the customer&apos;s M-Pesa message and{" "}
              <button type="button" className="font-semibold underline" onClick={onUseCode}>use the M-Pesa code</button>.
            </div>
          )}
          {matches.length === 0 && (
            <div className="mt-4 flex items-center gap-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-teal-200 border-t-teal-700" aria-hidden />
              Waiting for a payment of {formatKes(due)}…
            </div>
          )}
          {matches.length > 0 && <ul className="mt-4 space-y-2">{matches.map((r) => <Row key={r.id} r={r} best />)}</ul>}
          {search === null ? (
            <>
              {lastHour.length > 0 && (
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-slate-600">Other unused payments in the last hour ({lastHour.length})</summary>
                  <ul className="mt-2 max-h-56 space-y-2 overflow-y-auto">{lastHour.map((r) => <Row key={r.id} r={r} />)}</ul>
                </details>
              )}
              <button type="button" className="mt-3 text-sm text-teal-700 underline" onClick={() => setSearch(String(due / 100))}>
                Can&apos;t see it? Search all of today&apos;s payments of {formatKes(due)}
              </button>
            </>
          ) : (
            <div className="mt-3">
              <input
                className="input"
                type="search"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Amount, name, number or M-Pesa code"
                aria-label="Search the last 24 hours of till payments"
              />
              <p className="mt-1 text-xs text-slate-500">
                All payments to the till in the last 24 hours ({(rows ?? []).length}). {found.length} match.
              </p>
              <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">{found.map((r) => <Row key={r.id} r={r} />)}</ul>
              <button type="button" className="mt-2 text-sm text-slate-600 underline" onClick={() => setSearch(null)}>Close search</button>
            </div>
          )}
        </>
      )}
      <div className="mt-4">
        <button type="button" className="btn-secondary w-full" onClick={onCancel} disabled={pending}>Back</button>
      </div>
    </div>
  );
}

/** Matches an amount ("16", "1,500"), part of a name, phone digits or an M-Pesa code. */
function searchPayments(rows: TillPayment[], q: string) {
  const t = q.trim().toLowerCase();
  if (!t) return rows;
  const amount = Number(t.replace(/,/g, ""));
  return rows.filter(
    (r) =>
      (Number.isFinite(amount) && amount > 0 && r.amountCents === Math.round(amount * 100)) ||
      (r.who ?? "").toLowerCase().includes(t) ||
      r.transId.toLowerCase().includes(t),
  );
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-KE", { timeZone: "Africa/Nairobi", hour: "2-digit", minute: "2-digit" });
}

function CodePay({
  totalCents,
  pay,
  onCancel,
  intro,
}: {
  totalCents: number;
  pay: (code: string) => Promise<void>;
  onCancel: () => void;
  intro?: React.ReactNode;
}) {
  const [code, setCode] = useState("");
  const [pending, start] = useTransition();
  const valid = /^[A-Za-z0-9]{10}$/.test(code.trim());
  const go = () => start(() => pay(code.trim()));
  return (
    <>
      <p className="mt-4 text-sm text-slate-600">
        {intro ?? <>The customer paid {formatKes(totalCents)} to your till or paybill themselves. Check the M-Pesa message, then type its code.</>}
      </p>
      <label className="label mt-3" htmlFor="code">M-Pesa code</label>
      <input
        id="code"
        autoFocus
        className="input text-2xl uppercase tracking-widest"
        maxLength={10}
        placeholder="TLK2AB3CDE"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && valid && !pending) go(); if (e.key === "Escape") onCancel(); }}
      />
      <Actions onCancel={onCancel} pending={pending} disabled={!valid} onGo={go} label="Complete sale" />
    </>
  );
}

function Actions({ onCancel, pending, disabled, onGo, label }: { onCancel: () => void; pending: boolean; disabled: boolean; onGo: () => void; label: string }) {
  return (
    <div className="mt-4 grid grid-cols-3 gap-2">
      <button type="button" className="btn-secondary" onClick={onCancel} disabled={pending}>Back</button>
      <button type="button" className="btn-primary col-span-2 py-3 text-lg" onClick={onGo} disabled={disabled || pending}>
        {pending ? "Please wait…" : label}
      </button>
    </div>
  );
}

function TabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick} className={`rounded-md px-2 py-1.5 font-medium ${active ? "bg-white shadow" : "text-slate-600"}`}>
      {children}
    </button>
  );
}
