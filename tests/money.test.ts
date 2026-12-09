import { describe, expect, it } from "vitest";
import { formatKes, lineTotal, toCents } from "@/lib/money";
import { addToCart, cartTotal, setQuantity } from "@/lib/cart";
import { startOfShopDay } from "@/lib/time";

describe("money", () => {
  it("parses shillings into cents", () => {
    expect(toCents("120")).toBe(12000);
    expect(toCents("1,250.50")).toBe(125050);
    expect(toCents("0.1")).toBe(10);
    expect(Number.isNaN(toCents("abc"))).toBe(true);
  });
  it("formats KES", () => {
    expect(formatKes(125050)).toBe("KES 1,250.50");
    expect(formatKes(12000)).toBe("KES 120");
  });
  it("prices weighed items to the cent", () => {
    expect(lineTotal(0.375, 18000)).toBe(6750); // 375 g at 180/kg
  });
});

describe("cart", () => {
  const sugar = { productId: 1, name: "Sugar", unitPriceCents: 18000, unit: "piece" as const };
  it("adds the same item twice as quantity 2", () => {
    const c = addToCart(addToCart([], sugar), sugar);
    expect(c).toHaveLength(1);
    expect(c[0].quantity).toBe(2);
    expect(cartTotal(c)).toBe(36000);
  });
  it("removes an item when quantity drops to 0", () => {
    expect(setQuantity(addToCart([], sugar), 1, 0)).toHaveLength(0);
  });
});

describe("shop day", () => {
  it("starts at midnight Nairobi time", () => {
    // 2026-12-09 01:30 in Nairobi = 2026-12-08 22:30 UTC
    const d = startOfShopDay(new Date("2026-12-08T22:30:00Z"));
    expect(d.toISOString()).toBe("2026-12-08T21:00:00.000Z");
  });
});
