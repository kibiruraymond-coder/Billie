import { describe, expect, it } from "vitest";
import { matchProduct, parseReceiptText, quantityAndPrice } from "@/lib/receipt-parse";

const products = [
  { id: 1, name: "Milk 500ml", barcode: "6161100100011" },
  { id: 2, name: "Eggs tray", barcode: null },
  { id: 3, name: "Sugar 2kg", barcode: null },
  { id: 4, name: "Bread 400g", barcode: null },
  { id: 5, name: "Royco Mchuzi Mix 200g", barcode: null },
];

describe("reading receipts", () => {
  it("finds quantity and unit price from the numbers on a line", () => {
    expect(quantityAndPrice([24, 52, 1248])).toEqual({ quantity: 24, price: 52 });
    expect(quantityAndPrice([3, 24, 52, 1248])).toEqual({ quantity: 24, price: 52 });
    expect(quantityAndPrice([24, 52])).toEqual({ quantity: 24, price: 52 });
    expect(quantityAndPrice([30])).toEqual({ quantity: 30, price: null });
  });

  it("reads a printed supplier receipt and skips totals", () => {
    const text = `KENCHIC LTD
INVOICE NO 2231
MILK 500ML 24 52.00 1,248.00
SUGAR 2KG 10 x 260.00 2,600.00
Bread 400g 20 @ 57 1140
SUB TOTAL 4,988.00
VAT 16% 688.00
TOTAL 4,988.00`;
    const lines = parseReceiptText(text);
    expect(lines.map((l) => [l.name, l.quantity, l.price])).toEqual([
      ["KENCHIC LTD", null, null],
      ["MILK 500ML", 24, 52],
      ["SUGAR 2KG", 10, 260],
      ["Bread 400g", 20, 57],
    ]);
  });

  it("reads a handwritten-style list of names and quantities", () => {
    const lines = parseReceiptText("eggs 30\nmilk 12\nsugar 2kg - 5");
    expect(lines.map((l) => [l.name, l.quantity])).toEqual([["eggs", 30], ["milk", 12], ["sugar 2kg -", 5]]);
  });

  it("matches read names to products, forgiving OCR slips", () => {
    expect(matchProduct("MILK 500ML", products)?.product.id).toBe(1);
    expect(matchProduct("M1LK 5OOML", products)?.product.id).toBe(1);
    expect(matchProduct("eggs", products)?.product.id).toBe(2);
    expect(matchProduct("ROYCO MCHUZI 200G", products)?.product.id).toBe(5);
    expect(matchProduct("KENCHIC LTD", products)).toBeNull();
    expect(matchProduct("item 6161100100011", products)?.product.id).toBe(1);
  });
});
