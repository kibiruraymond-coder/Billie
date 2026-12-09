"use client";
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { unlockTill } from "@/app/pos/actions";

export function PinScreen({ shopName, people }: { shopName: string; people: { id: number; name: string }[] }) {
  const [who, setWho] = useState<{ id: number; name: string } | null>(people.length === 1 ? people[0] : null);
  const [pin, setPin] = useState("");
  const [state, action, pending] = useActionState(unlockTill, undefined);
  const formRef = useRef<HTMLFormElement>(null);

  // Let people type the PIN on a keyboard too.
  useEffect(() => {
    if (!who) return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) setPin((p) => (p.length < 6 ? p + e.key : p));
      else if (e.key === "Backspace") setPin((p) => p.slice(0, -1));
      else if (e.key === "Enter") formRef.current?.requestSubmit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [who]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-teal-800 px-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl">
        <div className="text-center">
          <div className="text-2xl font-bold text-teal-700">Billie</div>
          <div className="text-sm text-slate-500">{shopName}</div>
        </div>

        {!who ? (
          <div className="mt-6">
            <h1 className="mb-3 text-center font-semibold">Who is selling?</h1>
            {people.length === 0 && (
              <p className="text-center text-sm text-slate-500">No cashiers added yet. The owner can add them under Staff.</p>
            )}
            <div className="grid grid-cols-2 gap-2">
              {people.map((p) => (
                <button key={p.id} className="btn-secondary py-4" onClick={() => setWho(p)} type="button">
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <form ref={formRef} action={action} className="mt-6">
            <input type="hidden" name="staffId" value={who.id} />
            <input type="hidden" name="pin" value={pin} />
            <h1 className="text-center font-semibold">
              {who.name}, enter your PIN
            </h1>
            <div className="my-4 flex justify-center gap-3" aria-label={`${pin.length} digits entered`}>
              {Array.from({ length: Math.max(4, pin.length) }).map((_, i) => (
                <span key={i} className={`h-4 w-4 rounded-full ${i < pin.length ? "bg-teal-700" : "bg-slate-200"}`} />
              ))}
            </div>
            {state?.error && <p className="mb-3 text-center text-sm text-red-700" role="alert">{state.error}</p>}
            <div className="grid grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <Key key={d} onClick={() => setPin((p) => (p.length < 6 ? p + d : p))}>{d}</Key>
              ))}
              <Key onClick={() => setPin("")}>Clear</Key>
              <Key onClick={() => setPin((p) => (p.length < 6 ? p + "0" : p))}>0</Key>
              <button type="submit" disabled={pin.length < 4 || pending} className="btn-primary h-14 text-lg">
                {pending ? "…" : "OK"}
              </button>
            </div>
            {people.length > 1 && (
              <button type="button" className="mt-4 w-full text-sm text-teal-700" onClick={() => { setWho(null); setPin(""); }}>
                Not {who.name}?
              </button>
            )}
          </form>
        )}

        <Link href="/login" className="mt-6 block text-center text-xs text-slate-500">Owner log in</Link>
      </div>
    </main>
  );
}

function Key({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="h-14 rounded-lg bg-slate-100 text-xl font-semibold hover:bg-slate-200 active:bg-slate-300">
      {children}
    </button>
  );
}
