import { describe, expect, it } from "vitest";
import { productsWorkbook } from "@/lib/products-export";
import { pickSheet, rowsToImportText } from "@/lib/spreadsheet-import";
import { readXlsx } from "@/lib/xlsx-reader";

describe("products export", () => {
  it("writes an Excel file the product import reads back", async () => {
    const buf = productsWorkbook([
      { name: "Sugar 1kg", barcode: "6161101600019", costCents: 15000, priceCents: 17500, quantity: "24", category: "Groceries", active: true },
      { name: "Bread", barcode: null, costCents: 5550, priceCents: 6500, quantity: null, category: null, active: false },
    ]);
    const sheets = await readXlsx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    expect(sheets.map((s) => s.name)).toEqual(["Products"]);
    const rows = sheets[0].rows;
    expect(rows[0]).toEqual(["Product name", "Barcode", "Buying price", "Selling price", "In stock", "Category", "Hidden"]);
    expect(rows[1].slice(0, 6)).toEqual(["Sugar 1kg", "6161101600019", 150, 175, 24, "Groceries"]);
    expect(rows[1][6] ?? null).toBe(null);
    const sheet = pickSheet(sheets);
    expect(rowsToImportText(sheet!.rows).text).toBe("Sugar 1kg\t6161101600019\t175\t150\t24\tGroceries\nBread\t\t65\t55.5\t0\t");
  });

  it("keeps odd characters in product names", async () => {
    const buf = productsWorkbook([
      { name: 'Tea "Kericho" & <Ketepa>', barcode: "0012", costCents: 100, priceCents: 200, quantity: 1, category: "Café", active: true },
    ]);
    const sheets = await readXlsx(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    expect(sheets[0].rows[1].slice(0, 2)).toEqual(['Tea "Kericho" & <Ketepa>', "0012"]);
    expect(sheets[0].rows[1][5]).toBe("Café");
  });
});
