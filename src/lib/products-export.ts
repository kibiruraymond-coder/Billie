import { writeXlsx } from "@/lib/xlsx-writer";

export type ExportProduct = {
  name: string;
  barcode: string | null;
  costCents: number;
  priceCents: number;
  quantity: number | string | null;
  category: string | null;
  active: boolean;
};

// The headings match what the product import reads, so an exported file can be
// edited in Excel and imported straight back.
export const EXPORT_HEADER = ["Product name", "Barcode", "Buying price", "Selling price", "In stock", "Category", "Hidden"];

/** Builds the product list as an Excel (.xlsx) file. */
export function productsWorkbook(products: ExportProduct[]): Buffer {
  const rows = products.map((p) => [
    p.name,
    // Barcodes are written as text so Excel doesn't show them as 6.16E+12.
    p.barcode ? String(p.barcode) : null,
    p.costCents / 100,
    p.priceCents / 100,
    Number(p.quantity ?? 0),
    p.category || null,
    p.active ? null : "Yes",
  ]);
  const file = writeXlsx([
    { name: "Products", rows: [EXPORT_HEADER, ...rows], colWidths: [36, 16, 13, 13, 10, 18, 8] },
  ]);
  return Buffer.from(file.buffer, file.byteOffset, file.byteLength);
}
