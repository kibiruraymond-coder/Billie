"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { closeTill } from "@/app/pos/actions";
import { toCents } from "@/lib/money";

/**
 * End of a shift. The cashier counts the cash without being shown what Billie
 * expects (a "blind count"), then sees the report with any shortage.
 */
export function CloseTill({ queued, onCancel }: { queued: number; onCancel: () => void }) {
  const router = useRouter();
  const [cash, setCash] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      const cents = toCents(cash || "0");
      if (!Number.isFinite(cents) || cents < 0) return setError("Enter the cash you counted in shillings");
      const r = await closeTill({ countedCashCents: cents, note });
      if (!r.ok) return setError(r.error);
      router.push(`/pos/shift/${r.shiftId}?print=1`);
    });

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Close till">
      <div className="max-h-[92dvh] w-full max-w-sm overflow-y-auto rounded-t-2xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-h-[90vh] sm:rounded-2xl shadow-xl">
        <h2 className="text-lg font-semibold">Close till</h2>
        <p className="mt-1 text-sm text-slate-600">Count all the cash in the drawer, including the float you started with.</p>
        {queued > 0 && (
          <p className="mt-3 rounded bg-amber-100 p-2 text-sm text-amber-900">
            {queued} offline sale{queued > 1 ? "s are" : " is"} still waiting to sync. Connect to the internet before closing, or they will not be on this report.
          </p>
        )}
        <label className="label mt-4" htmlFor="counted">Cash counted (KES)</label>
        <input id="counted" className="input text-lg" inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value)} autoFocus />
        <label className="label mt-3" htmlFor="note">Note (optional)</label>
        <input id="note" className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. KES 200 paid for delivery" />
        {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={pending}>Cancel</button>
          <button type="button" className="btn-primary" onClick={submit} disabled={pending || cash.trim() === ""}>
            {pending ? "Closing…" : "Close and print report"}
          </button>
        </div>
      </div>
    </div>
  );
}
