"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { checkBillingPay, startBillingPay } from "@/app/dashboard/billing/actions";

export type PayOption = { key: string; label: string; amount: string; note?: string };

type Stage = { kind: "idle" } | { kind: "sending" } | { kind: "waiting"; paymentId: number; amount: string } | { kind: "paid" } | { kind: "error"; message: string };

/** Pick what to pay for, then Billie sends an M-Pesa prompt to the owner's phone. */
export function BillingPay({ options, defaultPhone, ready }: { options: PayOption[]; defaultPhone: string; ready: boolean }) {
  const router = useRouter();
  const [option, setOption] = useState(options[0]?.key ?? "");
  const [phone, setPhone] = useState(defaultPhone);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });

  useEffect(() => {
    if (stage.kind !== "waiting") return;
    let stop = false;
    const tick = async () => {
      if (stop) return;
      try {
        const r = await checkBillingPay(stage.paymentId);
        if (stop) return;
        if (r.status === "paid") {
          setStage({ kind: "paid" });
          router.refresh();
          return;
        }
        if (r.status === "failed") {
          setStage({ kind: "error", message: r.message });
          return;
        }
      } catch {
        // connection blip; keep trying
      }
      setTimeout(tick, 3000);
    };
    const t = setTimeout(tick, 3000);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [stage, router]);

  if (!options.length) return null;
  const chosen = options.find((o) => o.key === option);

  async function pay(e: React.FormEvent) {
    e.preventDefault();
    setStage({ kind: "sending" });
    const r = await startBillingPay({ option, phone });
    if (!r.ok) setStage({ kind: "error", message: r.error });
    else setStage({ kind: "waiting", paymentId: r.paymentId, amount: chosen?.amount ?? "" });
  }

  if (stage.kind === "waiting") {
    return (
      <div className="rounded-lg bg-teal-50 p-4 text-teal-900" role="status">
        <p className="font-semibold">Check your phone</p>
        <p className="text-sm">Enter your M-Pesa PIN to pay {stage.amount} to Billie. This page updates by itself.</p>
      </div>
    );
  }
  if (stage.kind === "paid") {
    return (
      <div className="rounded-lg bg-teal-50 p-4 text-teal-900" role="status">
        <p className="font-semibold">Payment received. Thank you!</p>
        <button type="button" className="btn-secondary mt-2" onClick={() => setStage({ kind: "idle" })}>Done</button>
      </div>
    );
  }

  return (
    <form onSubmit={pay} className="space-y-3">
      {stage.kind === "error" && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{stage.message}</p>}
      <fieldset className="space-y-2">
        <legend className="label">Pay for</legend>
        {options.map((o) => (
          <label key={o.key} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 ${option === o.key ? "border-teal-600 bg-teal-50" : "border-slate-200"}`}>
            <input type="radio" name="option" value={o.key} checked={option === o.key} onChange={() => setOption(o.key)} />
            <span className="flex-1">
              {o.label}
              {o.note && <span className="block text-xs text-slate-500">{o.note}</span>}
            </span>
            <b>{o.amount}</b>
          </label>
        ))}
      </fieldset>
      <div>
        <label className="label" htmlFor="billing-phone">M-Pesa phone number</label>
        <input id="billing-phone" className="input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0712 345 678" />
      </div>
      <button type="submit" className="btn-primary" disabled={!ready || stage.kind === "sending"}>
        {stage.kind === "sending" ? "Sending prompt…" : `Pay ${chosen?.amount ?? ""} with M-Pesa`}
      </button>
      {!ready && <p className="text-sm text-slate-500">Paying from here isn&apos;t switched on yet. Contact Billie to pay, and we&apos;ll add it to your account.</p>}
    </form>
  );
}
