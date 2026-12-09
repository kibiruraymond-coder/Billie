"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { checkMpesa, completeCashSale, completeManualMpesaSale, startMpesa } from "@/app/pos/actions";
import type { CartLine } from "@/lib/cart";
import { formatKes, toCents } from "@/lib/money";
import { addToQueue, isNetworkError, newClientId } from "@/lib/offline-queue";

export type Done = {
  saleId: number | null; // null when saved offline
  receiptNo: number | null;
  totalCents: number;
  changeCents: number;
  method: "cash" | "mpesa";
  mpesaCode?: string | null;
  offline?: boolean;
};

type Tab = "cash" | "prompt" | "code";

export function PayDialog({
  totalCents,
  cart,
  mpesaEnabled,
  onCancel,
  onDone,
}: {
  totalCents: number;
  cart: CartLine[];
  mpesaEnabled: boolean;
  onCancel: () => void;
  onDone: (d: Done) => void;
}) {
  const [tab, setTab] = useState<Tab>(mpesaEnabled ? "cash" : "cash");
  const [error, setError] = useState<string | null>(null);
  const lines = cart.map((l) => ({ productId: l.productId, quantity: l.quantity }));

  function saveOffline(payment: { method: "cash"; tenderedCents: number } | { method: "mpesa"; code: string }) {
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
      offline: true,
    });
  }

  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-label="Take payment">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Take payment</h2>
          <span className="text-2xl font-bold">{formatKes(totalCents)}</span>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 text-sm" role="tablist">
          <TabBtn active={tab === "cash"} onClick={() => { setTab("cash"); setError(null); }}>Cash</TabBtn>
          <TabBtn active={tab === "prompt"} onClick={() => { setTab("prompt"); setError(null); }}>M-Pesa prompt</TabBtn>
          <TabBtn active={tab === "code"} onClick={() => { setTab("code"); setError(null); }}>M-Pesa code</TabBtn>
        </div>

        {tab === "cash" && (
          <CashPay totalCents={totalCents} onCancel={onCancel} setError={setError} pay={async (tendered) => {
            try {
              const r = await completeCashSale({ lines, cashTenderedCents: tendered });
              if (r.ok) onDone({ ...r, method: "cash" });
              else setError(r.error);
            } catch (e) {
              if (isNetworkError(e)) saveOffline({ method: "cash", tenderedCents: tendered });
              else setError("The sale could not be saved. Try again.");
            }
          }} />
        )}
        {tab === "prompt" && (
          mpesaEnabled ? (
            <PromptPay totalCents={totalCents} lines={lines} onCancel={onCancel} setError={setError} onPaid={onDone} />
          ) : (
            <p className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              M-Pesa prompts are not set up for this shop. The owner can add them in Shop settings. Meanwhile, use the M-Pesa code tab.
            </p>
          )
        )}
        {tab === "code" && (
          <CodePay totalCents={totalCents} onCancel={onCancel} pay={async (code) => {
            try {
              const r = await completeManualMpesaSale({ lines, code });
              if (r.ok) onDone({ ...r, method: "mpesa", mpesaCode: code.toUpperCase() });
              else setError(r.error);
            } catch (e) {
              if (isNetworkError(e)) saveOffline({ method: "mpesa", code: code.toUpperCase() });
              else setError("The sale could not be saved. Try again.");
            }
          }} />
        )}

        {error && <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
      </div>
    </div>
  );
}

function CashPay({ totalCents, pay, onCancel, setError }: { totalCents: number; pay: (t: number) => Promise<void>; onCancel: () => void; setError: (e: string | null) => void }) {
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
      <Actions onCancel={onCancel} pending={pending} disabled={change < 0} onGo={go} label="Complete sale" />
    </>
  );
}

function PromptPay({
  totalCents,
  lines,
  onCancel,
  setError,
  onPaid,
}: {
  totalCents: number;
  lines: { productId: number; quantity: number }[];
  onCancel: () => void;
  setError: (e: string | null) => void;
  onPaid: (d: Done) => void;
}) {
  const [phone, setPhone] = useState("");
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
          onPaid({ saleId: s.saleId, receiptNo: s.receiptNo, totalCents: s.totalCents, changeCents: 0, method: "mpesa", mpesaCode: s.mpesaCode });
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
  }, [requestId, onPaid, setError]);

  const send = () => {
    setError(null);
    start(async () => {
      try {
        const r = await startMpesa({ lines, phone });
        if (r.ok) setRequestId(r.requestId);
        else setError(r.error);
      } catch {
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

function CodePay({ totalCents, pay, onCancel }: { totalCents: number; pay: (code: string) => Promise<void>; onCancel: () => void }) {
  const [code, setCode] = useState("");
  const [pending, start] = useTransition();
  const valid = /^[A-Za-z0-9]{10}$/.test(code.trim());
  const go = () => start(() => pay(code.trim()));
  return (
    <>
      <p className="mt-4 text-sm text-slate-600">
        The customer paid {formatKes(totalCents)} to your till or paybill themselves. Check the M-Pesa message, then type its code.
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
