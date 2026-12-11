import { describe, expect, it } from "vitest";
import { mapHeader, pickSheet, rowsToImportText } from "@/lib/spreadsheet-import";

describe("spreadsheet file import", () => {
  it("maps the standard Billie headings", () => {
    const { text, count } = rowsToImportText([
      ["Name", "Barcode", "Price", "Cost", "Stock", "Category"],
      ["Jogoo Maize Meal 2kg", null, 190, 162, 24, "Flour & Grains"],
      [null, null, null],
      ["Sugar 1kg", 6161101600014, 180, 160, 24, "Groceries"],
    ]);
    expect(count).toBe(2);
    expect(text).toBe("Jogoo Maize Meal 2kg\t\t190\t162\t24\tFlour & Grains\nSugar 1kg\t6161101600014\t180\t160\t24\tGroceries");
  });

  it("matches columns by heading in any order", () => {
    const { text } = rowsToImportText([
      ["Department", "Item Description", "Qty", "Buying Price", "Selling Price", "SKU"],
      ["Dairy", "Milk 500ml", 10, 55, 65, "123"],
    ]);
    expect(text).toBe("Milk 500ml\t123\t65\t55\t10\tDairy");
  });

  it("assumes the standard order when there is no header", () => {
    expect(rowsToImportText([["Bread", "", 65, 55, 5, "Bakery"]]).text).toBe("Bread\t\t65\t55\t5\tBakery");
  });

  it("does not treat a product row as a header", () => {
    expect(mapHeader(["Bread", "", 65])).toBeNull();
  });

  it("removes tabs and line breaks inside cells", () => {
    expect(rowsToImportText([["Name", "Price"], ["Tea\tleaves\n500g", 300]]).text).toBe("Tea leaves 500g\t\t300\t\t\t");
  });

  it("skips an instructions sheet and picks the product list", () => {
    const s = pickSheet([
      { name: "How to use", rows: [["How to load these products"]] },
      { name: "Products", rows: [["Name", "Price"], ["Bread", 65]] },
    ]);
    expect(s.name).toBe("Products");
  });
});
