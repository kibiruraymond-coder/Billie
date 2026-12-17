import { describe, expect, it } from "vitest";
import { formatQty, isMeasured, lineTotal, qtyForAmount } from "@/lib/money";
import { addToCart } from "@/lib/cart";

describe("loose goods sold by kg or litre", () => {
  it("prices half a kilo of rice", () => {
    expect(lineTotal(0.5, 12000)).toBe(6000);
  });

  it("works out the quantity from money's worth", () => {
    expect(qtyForAmount(6000, 12000)).toBe(0.5);
    const q = qtyForAmount(5000, 12000); // KES 50 of rice at 120/kg
    expect(q).toBe(0.417);
    expect(Math.abs(lineTotal(q, 12000) - 5000)).toBeLessThanOrEqual(6);
    expect(qtyForAmount(10000, 32000)).toBe(0.312); // KES 100 of oil at 320/L: a tie, so the customer gets the cheaper side
    expect(qtyForAmount(0, 12000)).toBe(0);
    expect(qtyForAmount(5000, 0)).toBe(0);
  });

  it("shows units on receipts", () => {
    expect(formatQty(0.5, "kg")).toBe("0.5 kg");
    expect(formatQty(1.25, "litre")).toBe("1.25 L");
    expect(formatQty(3, "piece")).toBe("3");
    expect(isMeasured("kg") && isMeasured("litre") && !isMeasured("pack")).toBe(true);
  });

  it("adds a weighed amount to the cart", () => {
    const c = addToCart([], { productId: 1, name: "Rice", unitPriceCents: 12000, unit: "kg" }, 0.5);
    expect(addToCart(c, c[0], 0.25)[0].quantity).toBe(0.75);
  });
});
