import { after } from "next/server";
import { callbackToken, settleMpesa } from "@/lib/mpesa-payments";
import { submitSaleToEtims } from "@/lib/etims-sync";
import { parseCallback, type StkCallback } from "@/lib/mpesa";

// Safaricom posts the result of every M-Pesa prompt here.
export async function POST(req: Request, ctx: RouteContext<"/api/mpesa/callback/[token]">) {
  const { token } = await ctx.params;
  if (token !== callbackToken()) return new Response("Not found", { status: 404 });
  const body = (await req.json().catch(() => null)) as StkCallback | null;
  const r = body && parseCallback(body);
  if (r) {
    try {
      const settled = await settleMpesa(r.checkoutRequestId, r);
      if (settled?.status === "paid" && settled.saleId) {
        const saleId = settled.saleId;
        after(() => submitSaleToEtims(saleId));
      }
    } catch (e) {
      console.error("M-Pesa callback failed", e);
    }
  }
  // Always acknowledge quickly so Safaricom doesn't retry.
  return Response.json({ ResultCode: 0, ResultDesc: "Accepted" });
}
