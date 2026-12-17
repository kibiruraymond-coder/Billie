import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { productsWorkbook } from "@/lib/products-export";
import { pickSheet, rowsToImportText, type Cell } from "@/lib/spreadsheet-import";

describe("products export", () => {
  it("writes an Excel file the product import reads back", () => {
    const buf = productsWorkbook([
      { name: "Sugar 1kg", barcode: "6161101600019", costCents: 15000, priceCents: 17500, quantity: "24", category: "Groceries", active: true },
      { name: "Bread", barcode: null, costCents: 5550, priceCents: 6500, quantity: null, category: null, active: false },
    ]);
    const wb = XLSX.read(buf, { type: "buffer" });
    const rows = XLSX.utils.sheet_to_json<Cell[]>(wb.Sheets.Products, { header: 1, raw: true, defval: null });
    expect(rows[0]).toEqual(["Product name", "Barcode", "Buying price", "Selling price", "In stock", "Category", "Hidden"]);
    expect(rows[1]).toEqual(["Sugar 1kg", "6161101600019", 150, 175, 24, "Groceries", null]);
    const sheet = pickSheet([{ name: "Products", rows }]);
    expect(rowsToImportText(sheet!.rows).text).toBe("Sugar 1kg\t6161101600019\t175\t150\t24\tGroceries\nBread\t\t65\t55.5\t0\t");
  });
});
