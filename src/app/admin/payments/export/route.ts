import { NextRequest } from "next/server";
import { getOwner } from "@/lib/auth";
import { isAdminEmail } from "@/lib/billing-store";
import { inRange, periodRange } from "@/lib/admin";
import { loadPayments } from "@/lib/admin-store";
import { paymentsWorkbook } from "@/lib/admin-export";

// Payments to Billie for a period, as Excel.
export async function GET(req: NextRequest) {
  const owner = await getOwner();
  if (!owner || !isAdminEmail(owner.email)) return new Response("Not found", { status: 404 });
  const sp = req.nextUrl.searchParams;
  const period = sp.get("period") || "this_month";
  const statusIn = sp.get("status");
  const status = ["all", "paid", "failed", "pending"].includes(statusIn ?? "") ? statusIn! : "paid";
  const all = await loadPayments(status === "all" ? {} : { status: status as "paid" | "pending" | "failed" });
  const list = inRange(all, periodRange(period));
  const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  return new Response(new Uint8Array(paymentsWorkbook(list)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="billie-payments-${period}-${day}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
