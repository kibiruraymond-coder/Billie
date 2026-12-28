"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { markUpdated, serverVersion, takeUpdatedFlag } from "@/lib/app-update";

/**
 * Shows "New update available" when Billie has been updated on the server since this page
 * opened, and "Billie is up to date" once the new version has loaded.
 */
export function UpdatePopup() {
  const pathname = usePathname();
  const [available, setAvailable] = useState(false);
  const [later, setLater] = useState(false);
  const [justUpdated, setJustUpdated] = useState(false);

  useEffect(() => {
    if (!takeUpdatedFlag()) return;
    const show = setTimeout(() => setJustUpdated(true), 0);
    const hide = setTimeout(() => setJustUpdated(false), 5000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, []);

  useEffect(() => {
    let mine: string | null = null;
    const check = async () => {
      const v = await serverVersion();
      if (!v) return;
      if (mine === null) mine = v;
      else if (v !== mine) setAvailable(true);
    };
    check();
    const t = setInterval(check, 60_000);
    const onFocus = () => check();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const onTill = pathname === "/pos";

  if (justUpdated && !available) {
    return (
      <div className="no-print fixed inset-x-0 top-3 z-[100] flex justify-center px-3" role="status">
        <div className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white shadow-lg">✓ Billie is up to date</div>
      </div>
    );
  }
  if (!available || later) return null;
  return (
    <div className="no-print fixed inset-x-0 bottom-20 z-[100] flex justify-center px-3 md:bottom-6" role="alertdialog" aria-label="New update available">
      <div className="flex w-full max-w-md flex-wrap items-center gap-3 rounded-xl border border-teal-200 bg-white p-4 shadow-2xl">
        <span className="text-2xl" aria-hidden>🎉</span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">New update available</div>
          <div className="text-sm text-slate-600">
            {onTill ? "Billie updates itself as soon as this sale is finished. Nothing is lost." : "A new version of Billie is ready."}
          </div>
        </div>
        {!onTill && (
          <div className="flex gap-2">
            <button type="button" className="btn-secondary" onClick={() => setLater(true)}>Later</button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                markUpdated();
                window.location.reload();
              }}
            >
              Update now
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
