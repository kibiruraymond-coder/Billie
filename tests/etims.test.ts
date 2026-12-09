import { describe, expect, it } from "vitest";
import { buildSalePayload, etimsDates, itemCode } from "@/lib/etims";

describe("eTIMS payloads", () => {
  const lines = [
    { itemCode: itemCode(1, "piece"), itemClass: "5059690800", name: "Sugar 1kg", unit: "piece" as const, quantity: 2, unitPriceCents: 18000, lineTotalCents: 36000, taxType: "vat16" as const },
    { itemCode: itemCode(2, "kg"), itemClass: "5059690800", name: "Tomatoes", unit: "kg" as const, quantity: 0.5, unitPriceCents: 12000, lineTotalCents: 6000, taxType: "exempt" as const },
  ];

  it("builds item codes KRA accepts", () => {
    expect(itemCode(6, "piece")).toBe("KE2NTU0000006");
    expect(itemCode(42, "kg")).toBe("KE2NTKG0000042");
  });

  it("uses Nairobi dates", () => {
    expect(etimsDates(new Date("2026-12-08T22:30:00Z"))).toEqual({ day: "20261209", full: "20261209013000" });
  });

  it("splits VAT-inclusive totals by tax type", () => {
    const p = buildSalePayload({
      tin: "P051234567X", branchId: "00", invoiceNo: 7, kind: "sale", paymentMethod: "mpesa",
      date: new Date("2026-12-09T07:00:00Z"), sellerName: "Wanjiru", shopName: "Mini Mart", lines,
    });
    expect(p.rcptTyCd).toBe("S");
    expect(p.pmtTyCd).toBe("06");
    expect(p.taxblAmtB).toBe(360);
    expect(p.taxAmtB).toBe(49.66); // 360 × 16/116
    expect(p.taxblAmtA).toBe(60);
    expect(p.taxAmtA).toBe(0);
    expect(p.totAmt).toBe(420);
    expect(p.totTaxAmt).toBe(49.66);
    expect(p.itemList[1]).toMatchObject({ qtyUnitCd: "KG", qty: 0.5, prc: 120, taxTyCd: "A" });
  });

  it("marks credit notes with the original invoice", () => {
    const p = buildSalePayload({
      tin: "P051234567X", branchId: "00", invoiceNo: 9, originalInvoiceNo: 7, kind: "credit", paymentMethod: "cash",
      date: new Date(), sellerName: "Otieno", shopName: "Mini Mart", lines,
    });
    expect(p).toMatchObject({ rcptTyCd: "R", orgInvcNo: 7, invcNo: 9, rfdRsnCd: "06", pmtTyCd: "01" });
  });
});
