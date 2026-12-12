import { billingCallbackToken, settleBillingPayment } from "@/lib/billing-store";
import { parseCallback, type StkCallback } from "@/lib/mpesa";

// Safaricom posts the result of each Billie subscription payment prompt here.
export async function POST(req: Request, ctx: RouteContext<"/api/billing/callback/[token]">) {
  const { token } = await ctx.params;
  if (token !== billingCallbackToken()) return new Response("Not found", { status: 404 });
  const body = (await req.json().catch(() => null)) as StkCallback | null;
  const r = body && parseCallback(body);
  if (r) {
    try {
      await settleBillingPayment(r.checkoutRequestId, r);
    } catch (e) {
      console.error("Billing callback failed", e);
    }
  }
  return Response.json({ ResultCode: 0, ResultDesc: "Accepted" });
}
