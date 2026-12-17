import * as XLSX from "xlsx";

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
    p.barcode || null,
    p.costCents / 100,
    p.priceCents / 100,
    Number(p.quantity ?? 0),
    p.category || null,
    p.active ? null : "Yes",
  ]);
  const sheet = XLSX.utils.aoa_to_sheet([EXPORT_HEADER, ...rows]);
  // Keep barcodes as text so Excel doesn't show them as 6.16E+12.
  rows.forEach((r, i) => {
    const ref = XLSX.utils.encode_cell({ r: i + 1, c: 1 });
    if (r[1]) sheet[ref] = { t: "s", v: String(r[1]) };
  });
  sheet["!cols"] = [{ wch: 36 }, { wch: 16 }, { wch: 13 }, { wch: 13 }, { wch: 10 }, { wch: 18 }, { wch: 8 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, "Products");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
