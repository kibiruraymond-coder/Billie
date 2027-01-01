"use client";
import { useEffect, useState, useTransition } from "react";
import { recentSales, voidFromTill } from "@/app/pos/actions";
import { formatKes } from "@/lib/money";
import { formatShopTime } from "@/lib/time";

type Row = Awaited<ReturnType<typeof recentSales>>[number];

export function RecentSales({ canVoid, ownShiftOnly, onClose }: { canVoid: boolean; /** Cashiers only see sales since they opened the till. */ ownShiftOnly: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [voiding, setVoiding] = useState<Row | null>(null);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [loadFailed, setLoadFailed] = useState(false);

  const load = () => recentSales().then((r) => { setRows(r); setLoadFailed(false); }).catch(() => setLoadFailed(true));
  useEffect(() => { load(); }, []);

  const doVoid = () =>
    start(async () => {
      setError(null);
      const r = await voidFromTill({ saleId: voiding!.id, reason, managerPin: pin || undefined });
      if (!r.ok) return setError(r.error);
      setVoiding(null);
      setReason("");
      setPin("");
      load();
    });

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Recent sales">
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-h-[90vh] sm:rounded-2xl shadow-xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Recent sales</h2>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
        </div>
        {voiding ? (
          <div className="space-y-3">
            <p className="text-sm">
              Void receipt <b>#{voiding.receiptNo}</b> for {formatKes(voiding.totalCents)}? The items go back into stock. Give the customer their money back.
            </p>
            <div>
              <label className="label" htmlFor="reason">Reason</label>
              <input id="reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Customer returned the item" autoFocus />
            </div>
            {!canVoid && (
              <div>
                <label className="label" htmlFor="mgrpin">Manager PIN</label>
                <input id="mgrpin" className="input" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} />
              </div>
            )}
            {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p>}
            <div className="flex gap-2">
              <button type="button" className="btn-secondary" onClick={() => { setVoiding(null); setError(null); }}>Back</button>
              <button type="button" className="btn-danger" disabled={pending} onClick={doVoid}>{pending ? "Voiding…" : "Void sale"}</button>
            </div>
          </div>
        ) : loadFailed ? (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="alert">
            The list could not be loaded. Check the internet, then close this and open it again, or reload the page (F5). Sales already saved are safe.
          </p>
        ) : rows === null ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {rows.map((r) => (
              <li key={r.id} className={`flex items-center gap-2 py-2 ${r.status === "voided" ? "text-slate-400 line-through" : ""}`}>
                <a className="font-medium text-teal-800" href={`/pos/receipt/${r.id}?print=1`} target="_blank" rel="noopener">#{r.receiptNo}</a>
                <span className="text-slate-500">{formatShopTime(new Date(r.createdAt))} · {r.sellerName}</span>
                <span className="ml-auto font-semibold">{formatKes(r.totalCents)}</span>
                {r.status !== "voided" && (
                  <button type="button" className="rounded px-2 py-1 text-xs text-red-700 hover:bg-red-50" onClick={() => setVoiding(r)}>Void</button>
                )}
              </li>
            ))}
            {rows.length === 0 && <li className="py-4 text-center text-slate-500">
              {ownShiftOnly ? "No sales since you opened this till. The owner can see earlier sales in Dashboard, Sales." : "No sales yet."}
            </li>}
          </ul>
        )}
      </div>
    </div>
  );
}
