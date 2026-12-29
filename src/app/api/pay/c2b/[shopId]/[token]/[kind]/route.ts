import { c2bToken, recordTillPayment } from "@/lib/till-payments";
import type { C2bConfirmation } from "@/lib/mpesa";

// Safaricom posts every payment made straight to the shop's till here (C2B).
// "validate" is only called if Safaricom turns on validation for the till; we accept everything.
export async function POST(req: Request, ctx: RouteContext<"/api/pay/c2b/[shopId]/[token]/[kind]">) {
  const { shopId, token, kind } = await ctx.params;
  const id = Number(shopId);
  if (!Number.isInteger(id) || token !== c2bToken(id) || (kind !== "confirm" && kind !== "validate")) {
    console.warn(`Till payment notice refused: wrong address for shop ${id}`);
    return new Response("Not found", { status: 404 });
  }
  if (kind === "confirm") {
    const body = (await req.json().catch(() => null)) as C2bConfirmation | null;
    try {
      if (!(await recordTillPayment(id, body))) console.warn(`Till payment notice for shop ${id} could not be read`);
    } catch (e) {
      console.error("Till payment notice failed", e);
    }
  }
  // Always acknowledge quickly so Safaricom doesn't retry or reverse the payment.
  return Response.json({ ResultCode: 0, ResultDesc: "Accepted" });
}
