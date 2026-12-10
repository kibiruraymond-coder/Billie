"use client";
import { useRef, useState } from "react";
import { pickSheet, rowsToImportText, type Cell } from "@/lib/spreadsheet-import";

/**
 * A "+" button that opens a whole Excel (.xlsx/.xls) or CSV file from the phone
 * or computer, reads it in the browser, puts the products into the import box
 * and submits the import form it sits in.
 */
export function SpreadsheetFileButton({ textareaName = "rows" }: { textareaName?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File) {
    setBusy(true);
    setMsg({ text: `Reading ${file.name}…` });
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
      const sheets = wb.SheetNames.map((name) => ({
        name,
        rows: XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets[name], { header: 1, raw: true, defval: null }),
      }));
      const sheet = pickSheet(sheets);
      const { text, count } = rowsToImportText(sheet?.rows ?? []);
      if (!count) {
        setMsg({ text: `No products found in ${file.name}.`, bad: true });
        return;
      }
      const form = input.current?.form;
      const box = form?.elements.namedItem(textareaName) as HTMLTextAreaElement | null;
      if (!form || !box) return;
      box.value = text;
      setMsg({ text: `Importing ${count} products from ${file.name}…` });
      form.requestSubmit();
    } catch {
      setMsg({ text: `Couldn't read ${file.name}. Save it as .xlsx or .csv and try again.`, bad: true });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div>
      <input
        ref={input}
        type="file"
        className="hidden"
        accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
        }}
      />
      <button
        type="button"
        className="btn-secondary inline-flex items-center gap-2"
        disabled={busy}
        onClick={() => input.current?.click()}
        aria-label="Import an Excel or CSV file"
      >
        <span className="text-lg leading-none font-bold">+</span>
        <span>{busy ? "Reading file…" : "Import Excel / CSV file"}</span>
      </button>
      {msg && <p className={`mt-2 text-xs ${msg.bad ? "text-red-700" : "text-slate-500"}`}>{msg.text}</p>}
    </div>
  );
}
