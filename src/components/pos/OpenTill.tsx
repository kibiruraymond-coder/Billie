"use client";
import { useActionState } from "react";
import { lockTill, openTill } from "@/app/pos/actions";

/** Start of a shift: count the cash already in the drawer (the float). */
export function OpenTill({ shopName, sellerName }: { shopName: string; sellerName: string }) {
  const [state, action, pending] = useActionState(openTill, undefined);
  return (
    <main className="flex min-h-screen items-center justify-center bg-teal-800 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="text-center">
          <div className="text-2xl font-bold text-teal-700">Billie</div>
          <div className="text-sm text-slate-500">{shopName}</div>
        </div>
        <form action={action} className="mt-6 space-y-4">
          <h1 className="text-center font-semibold">Open the till, {sellerName}</h1>
          <div>
            <label className="label" htmlFor="float">Cash in the drawer now (KES)</label>
            <input className="input text-lg" id="float" name="float" inputMode="decimal" placeholder="0" autoFocus />
            <p className="mt-1 text-xs text-slate-500">Count the coins and notes you are starting with, so your end-of-day report balances.</p>
          </div>
          {state?.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
          <button className="btn-primary w-full py-3 text-lg" type="submit" disabled={pending}>
            {pending ? "Opening…" : "Open till and start selling"}
          </button>
        </form>
        <form action={lockTill} className="mt-3 text-center">
          <button className="text-sm text-teal-700" type="submit">Not you? Lock</button>
        </form>
      </div>
    </main>
  );
}
