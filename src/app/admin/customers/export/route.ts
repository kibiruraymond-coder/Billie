import { NextRequest } from "next/server";
import { getOwner } from "@/lib/auth";
import { isAdminEmail } from "@/lib/billing-store";
import { filterCustomers, sortCustomers } from "@/lib/admin";
import { loadCustomers } from "@/lib/admin-store";
import { customersWorkbook } from "@/lib/admin-export";

// The customer list (with the same search and filters as the page) as Excel.
export async function GET(req: NextRequest) {
  const owner = await getOwner();
  if (!owner || !isAdminEmail(owner.email)) return new Response("Not found", { status: 404 });
  const sp = req.nextUrl.searchParams;
  const f = { q: sp.get("q") ?? "", plan: sp.get("plan") ?? "", status: sp.get("status") ?? "" };
  const list = sortCustomers(filterCustomers(await loadCustomers(), f), sp.get("sort") ?? "");
  const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  return new Response(new Uint8Array(customersWorkbook(list)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="billie-customers-${day}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
