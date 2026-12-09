"use client";
import { useEffect } from "react";

/** Opens the print dialog when the receipt loads, or renders a Print button. */
export function PrintOnLoad({ button = false }: { button?: boolean }) {
  useEffect(() => {
    if (!button) window.print();
  }, [button]);
  if (!button) return null;
  return (
    <button type="button" className="btn-primary w-full" onClick={() => window.print()}>
      Print
    </button>
  );
}
