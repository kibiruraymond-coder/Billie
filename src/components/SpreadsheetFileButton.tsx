"use client";
import { useRef, useState } from "react";
import { pickSheet, rowsToImportText } from "@/lib/spreadsheet-import";
import { parseCsv, readXlsx, type Sheet } from "@/lib/xlsx-reader";

const MAX_FILE_BYTES = 20 * 1024 * 1024;

/**
 * A "+" button that opens a whole Excel (.xlsx) or CSV file from the phone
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
      const lower = file.name.toLowerCase();
      if (file.size > MAX_FILE_BYTES) {
        setMsg({ text: `${file.name} is too big. Keep the file under 20 MB.`, bad: true });
        return;
      }
      if (lower.endsWith(".xls")) {
        setMsg({ text: `${file.name} is an old Excel file. Save it as .xlsx or .csv and try again.`, bad: true });
        return;
      }
      let sheets: Sheet[];
      if (lower.endsWith(".csv") || file.type === "text/csv") {
        sheets = [{ name: file.name, rows: parseCsv(await file.text()) }];
      } else {
        sheets = await readXlsx(await file.arrayBuffer());
      }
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
        accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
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
