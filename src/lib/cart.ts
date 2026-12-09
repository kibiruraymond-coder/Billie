import { lineTotal, roundQty } from "./money";

export type CartLine = {
  productId: number;
  name: string;
  unitPriceCents: number;
  quantity: number;
  unit: "piece" | "kg" | "litre" | "pack";
};

export function addToCart(lines: CartLine[], item: Omit<CartLine, "quantity">, qty = 1): CartLine[] {
  const existing = lines.find((l) => l.productId === item.productId);
  if (existing) {
    return lines.map((l) =>
      l.productId === item.productId ? { ...l, quantity: roundQty(l.quantity + qty) } : l,
    );
  }
  return [...lines, { ...item, quantity: roundQty(qty) }];
}

export function setQuantity(lines: CartLine[], productId: number, qty: number): CartLine[] {
  if (!(qty > 0)) return lines.filter((l) => l.productId !== productId);
  return lines.map((l) => (l.productId === productId ? { ...l, quantity: roundQty(qty) } : l));
}

export function cartTotal(lines: CartLine[]): number {
  return lines.reduce((sum, l) => sum + lineTotal(l.quantity, l.unitPriceCents), 0);
}
