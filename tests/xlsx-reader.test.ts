import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseCsv, readXlsx } from "@/lib/xlsx-reader";
import { pickSheet, rowsToImportText } from "@/lib/spreadsheet-import";

function fixture(name: string): ArrayBuffer {
  const b = readFileSync(path.join(import.meta.dirname, "fixtures", name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

describe("reading .xlsx files without a package", () => {
  it("reads a workbook saved by a spreadsheet program", async () => {
    const sheets = await readXlsx(fixture("products-libreoffice.xlsx"));
    expect(sheets).toHaveLength(1);
    expect(sheets[0].rows[0]).toEqual(["Name", "Barcode", "Price", "Cost", "Stock", "Category"]);
    expect(rowsToImportText(sheets[0].rows).text).toBe(
      'Jogoo Maize Meal 2kg\t\t190\t162\t24\tFlour & Grains\nSugar 1kg\t6161101600014\t180\t160\t24\tGroceries\nTea "Kericho" 500g\t\t300\t250\t10\tDrinks',
    );
  });

  it("handles shared and inline text, formulas, gaps, prefixes and several sheets", async () => {
    const sheets = await readXlsx(fixture("products-two-sheets.xlsx"));
    expect(sheets.map((s) => s.name)).toEqual(["How to use", "Products & prices"]);
    expect(sheets[1].rows).toEqual([
      ["Item Description", null, "Selling Price", "Dept", "Active"],
      ["Milk 500ml", null, 65, "Dairy", true],
      ["Bread & butter", null, null],
    ]);
    expect(pickSheet(sheets).name).toBe("Products & prices");
  });

  it("refuses a file that is not a workbook", async () => {
    await expect(readXlsx(new TextEncoder().encode("Name,Price\nBread,65").buffer as ArrayBuffer)).rejects.toThrow();
  });
});

describe("reading .csv files", () => {
  it("handles quotes, doubled quotes and empty cells", () => {
    expect(parseCsv('Name,Barcode,Price\n"Tea ""Kericho"", 500g",,300\nBread,123,65\n')).toEqual([
      ["Name", "Barcode", "Price"],
      ['Tea "Kericho", 500g', "", "300"],
      ["Bread", "123", "65"],
    ]);
  });

  it("detects semicolons and Windows line endings, and drops the byte-order mark", () => {
    expect(parseCsv("﻿Name;Price\r\nBread;65\r\n")).toEqual([
      ["Name", "Price"],
      ["Bread", "65"],
    ]);
  });

  it("keeps line breaks inside quoted cells for the import to clean up", () => {
    const rows = parseCsv('Name,Price\n"Tea\nleaves",300');
    expect(rowsToImportText(rows).text).toBe("Tea leaves\t\t300\t\t\t");
  });
});
