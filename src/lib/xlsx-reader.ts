// Reads the sheets of an .xlsx file, and the rows of a .csv file, without any
// third-party package. An .xlsx file is a zip of XML files: this unpacks it with
// the browser's own DecompressionStream and reads the few XML parts it needs.
// Only cell values are read; formulas, styles and pictures are ignored.

import type { Cell } from "@/lib/spreadsheet-import";

export type Sheet = { name: string; rows: Cell[][] };

/** Largest unpacked size accepted for one part of the file, to stop zip bombs. */
const MAX_PART_BYTES = 50 * 1024 * 1024;

// ---------- zip ----------

type ZipEntry = { method: number; compSize: number; offset: number };

function readZipDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-directory record sits in the last 22 to 65,557 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip file");
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const names = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  for (let n = 0; n < count; n++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) throw new Error("Broken zip directory");
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const offset = view.getUint32(p + 42, true);
    const name = names.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.set(name.replace(/^\/+/, ""), { method, compSize, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_PART_BYTES) {
      await reader.cancel();
      throw new Error("File is too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

async function readZipText(bytes: Uint8Array, entries: Map<string, ZipEntry>, name: string): Promise<string | null> {
  const e = entries.get(name);
  if (!e) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (e.offset + 30 > bytes.length || view.getUint32(e.offset, true) !== 0x04034b50) throw new Error("Broken zip entry");
  const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
  const data = bytes.subarray(start, start + e.compSize);
  let raw: Uint8Array;
  if (e.method === 0) raw = data;
  else if (e.method === 8) raw = await inflate(data);
  else throw new Error("Unsupported compression");
  if (raw.length > MAX_PART_BYTES) throw new Error("File is too large");
  return new TextDecoder().decode(raw);
}

// ---------- XML (machine-written by Excel, so a simple scanner is enough) ----------

function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_m, code: string) => {
    if (code === "amp") return "&";
    if (code === "lt") return "<";
    if (code === "gt") return ">";
    if (code === "quot") return '"';
    if (code === "apos") return "'";
    const n = code[1] === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    try {
      return String.fromCodePoint(n);
    } catch {
      return "";
    }
  });
}

/** Removes namespace prefixes from tag names, so <x:row> reads as <row>. */
function stripTagPrefixes(xml: string): string {
  return xml.replace(/<(\/?)[A-Za-z_][\w.-]*:/g, "<$1");
}

function attr(attrs: string, name: string): string | null {
  const key = ` ${name}=`;
  const flat = " " + attrs.replace(/\s+/g, " ");
  const i = flat.indexOf(key);
  if (i < 0) return null;
  const s = flat.slice(i + key.length);
  const q = s[0];
  if (q !== '"' && q !== "'") return null;
  const end = s.indexOf(q, 1);
  return end < 0 ? null : decodeXml(s.slice(1, end));
}

/** Every <tag ...>inner</tag> or <tag .../> in order. Not for tags nested in themselves. */
function elements(xml: string, tag: string): { attrs: string; inner: string }[] {
  const out: { attrs: string; inner: string }[] = [];
  const open = "<" + tag;
  const close = "</" + tag + ">";
  let p = 0;
  for (;;) {
    const i = xml.indexOf(open, p);
    if (i < 0) break;
    const next = xml[i + open.length];
    if (next !== ">" && next !== "/" && next !== " " && next !== "\t" && next !== "\n" && next !== "\r") {
      p = i + open.length;
      continue;
    }
    const gt = xml.indexOf(">", i);
    if (gt < 0) break;
    const selfClosing = xml[gt - 1] === "/";
    const attrs = xml.slice(i + open.length, selfClosing ? gt - 1 : gt);
    if (selfClosing) {
      out.push({ attrs, inner: "" });
      p = gt + 1;
      continue;
    }
    const end = xml.indexOf(close, gt + 1);
    if (end < 0) break;
    out.push({ attrs, inner: xml.slice(gt + 1, end) });
    p = end + close.length;
  }
  return out;
}

/** Joins the text of every <t> inside a string item, skipping phonetic guides. */
function textOf(xml: string): string {
  let plain = "";
  let p = 0;
  for (;;) {
    const i = xml.indexOf("<rPh", p);
    if (i < 0) break;
    const end = xml.indexOf("</rPh>", i);
    if (end < 0) break;
    plain += xml.slice(p, i);
    p = end + "</rPh>".length;
  }
  plain += xml.slice(p);
  return elements(plain, "t")
    .map((t) => decodeXml(t.inner))
    .join("");
}

function columnIndex(ref: string | null): number | null {
  if (!ref) return null;
  let n = 0;
  let i = 0;
  for (; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c >= 65 && c <= 90) n = n * 26 + (c - 64);
    else if (c >= 97 && c <= 122) n = n * 26 + (c - 96);
    else break;
  }
  return i === 0 ? null : n - 1;
}

function readSheetRows(xml: string, shared: string[]): Cell[][] {
  const rows: Cell[][] = [];
  const data = elements(xml, "sheetData")[0]?.inner ?? "";
  for (const row of elements(data, "row")) {
    const cells: Cell[] = [];
    let next = 0;
    for (const c of elements(row.inner, "c")) {
      const col = columnIndex(attr(c.attrs, "r")) ?? next;
      next = col + 1;
      if (col > 16383) continue;
      const type = attr(c.attrs, "t");
      const v = elements(c.inner, "v")[0];
      let value: Cell = null;
      if (type === "inlineStr") value = textOf(elements(c.inner, "is")[0]?.inner ?? "");
      else if (!v) value = null;
      else if (type === "s") value = shared[Number(v.inner)] ?? null;
      else if (type === "b") value = v.inner.trim() === "1";
      else if (type === "e") value = null;
      else if (type === "str") value = decodeXml(v.inner);
      else {
        const n = Number(v.inner);
        value = Number.isFinite(n) ? n : decodeXml(v.inner);
      }
      while (cells.length < col) cells.push(null);
      cells[col] = value;
    }
    rows.push(cells);
  }
  return rows;
}

/** Reads every sheet of an .xlsx workbook, in the order Excel shows them. */
export async function readXlsx(buf: ArrayBuffer): Promise<Sheet[]> {
  const bytes = new Uint8Array(buf);
  const zip = readZipDirectory(bytes);
  const read = async (name: string) => {
    const xml = await readZipText(bytes, zip, name);
    return xml === null ? null : stripTagPrefixes(xml);
  };

  const workbook = await read("xl/workbook.xml");
  if (workbook === null) throw new Error("Not an Excel workbook");
  const rels = (await read("xl/_rels/workbook.xml.rels")) ?? "";
  const targets = new Map<string, string>();
  for (const r of elements(rels, "Relationship")) {
    const id = attr(r.attrs, "Id");
    const target = attr(r.attrs, "Target");
    if (id && target) targets.set(id, target.startsWith("/") ? target.slice(1) : "xl/" + target);
  }

  const sharedXml = (await read("xl/sharedStrings.xml")) ?? "";
  const shared = elements(sharedXml, "si").map((si) => textOf(si.inner));

  const sheets: Sheet[] = [];
  for (const s of elements(workbook, "sheet")) {
    const name = attr(s.attrs, "name") ?? `Sheet${sheets.length + 1}`;
    const rid = attr(s.attrs, "r:id");
    const path = (rid && targets.get(rid)) || `xl/worksheets/sheet${sheets.length + 1}.xml`;
    const xml = await read(path.replace(/\/\.\//g, "/"));
    sheets.push({ name, rows: xml === null ? [] : readSheetRows(xml, shared) });
  }
  return sheets;
}

// ---------- CSV ----------

/** Splits CSV text into rows. Handles quoted cells, "" inside quotes, and comma, semicolon or tab separators. */
export function parseCsv(text: string): Cell[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const counts: [string, number][] = [",", ";", "\t"].map((d) => [d, firstLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  const sep = counts[0][1] > 0 ? counts[0][0] : ",";

  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
