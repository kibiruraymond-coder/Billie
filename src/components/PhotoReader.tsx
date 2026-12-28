"use client";
import { useRef, useState } from "react";
import { parseReceiptText, type ParsedLine } from "@/lib/receipt-parse";

/** Shrinks big phone photos and turns them grey, which reads faster and better. */
async function preparePhoto(file: File): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.filter = "grayscale(1) contrast(1.4)";
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}

/**
 * Billie's free photo reader: reads a photo of a supplier receipt or a stock list on this
 * phone or computer (no outside service, no cost) and hands back the lines it found.
 */
export function PhotoReader({ onRead }: { onRead: (lines: ParsedLine[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function read(file: File) {
    setBusy(true);
    setError(null);
    setStatus("Getting the reader ready… (the first time takes a moment)");
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker("eng", 1, {
        workerPath: "/ocr/worker.min.js",
        corePath: "/ocr",
        langPath: "/ocr",
        logger: (m: { status: string; progress: number }) => {
          if (m.status === "recognizing text") setStatus(`Reading the photo… ${Math.round(m.progress * 100)}%`);
        },
      });
      try {
        // Lines of text in a single column, like a receipt.
        await worker.setParameters({ tessedit_pageseg_mode: "6" as never, preserve_interword_spaces: "1" });
        const canvas = await preparePhoto(file);
        const { data } = await worker.recognize(canvas);
        const lines = parseReceiptText(data.text);
        if (!lines.length) setError("Billie couldn't find any products in that photo. Try again closer, flat and in good light.");
        else onRead(lines);
      } finally {
        await worker.terminate();
      }
    } catch (e) {
      console.error(e);
      setError("The photo could not be read. Check the connection and try again.");
    } finally {
      setBusy(false);
      setStatus(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="rounded-lg border border-dashed border-teal-300 bg-teal-50/50 p-3">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => input.current?.click()}>
          📷 {busy ? "Reading…" : "Read a receipt photo"}
        </button>
        <span className="text-sm text-slate-600">
          {status ?? "Take a photo of the supplier's receipt or your stock list. Billie fills in the lines below for you to check."}
        </span>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) read(f);
        }}
      />
      {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}
