import Link from "next/link";
import { getBackOffice } from "@/lib/current-shop";
import { NavLinks } from "@/components/NavLinks";
import { ShopSwitcher } from "@/components/ShopSwitcher";
import { BottomNav } from "@/components/BottomNav";
import { logout } from "../(auth)/actions";
import { accountOf, isAdminEmail } from "@/lib/billing-store";
import { access } from "@/lib/billing";
import { formatShopDate } from "@/lib/time";

export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const { owner, shops, shop } = await getBackOffice();
  const billing = access(accountOf(owner));
  const notice = billingNotice(owner.plan, billing);
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-2 md:py-3">
          <Link href="/dashboard" className="text-xl font-bold text-teal-700">Billie</Link>
          <span className="hidden text-sm text-slate-500 sm:inline">{owner.businessName}</span>
          {shops.length > 1 && <ShopSwitcher shops={shops} currentId={shop.id} />}
          <div className="ml-auto flex items-center gap-2">
            {isAdminEmail(owner.email) && (
              <span className="hidden md:block"><Link href="/admin" className="btn-secondary">Billie admin</Link></span>
            )}
            <Link href="/pos" className="btn-primary">Open till</Link>
            {/* On phones, Log out is under More in the bottom bar. */}
            <form action={logout} className="hidden md:block">
              <button className="btn-secondary" type="submit">Log out</button>
            </form>
          </div>
        </div>
        <div className="mx-auto hidden max-w-6xl px-4 pb-2 md:block">
          <NavLinks />
        </div>
      </header>
      {notice && (
        <div className={`px-4 py-2 text-center text-sm ${notice.urgent ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-900"}`} role="status">
          {notice.text}{" "}
          <Link href="/dashboard/billing" className="font-semibold underline">Go to billing</Link>
        </div>
      )}
      <main className="mx-auto max-w-6xl px-3 py-4 pb-28 sm:px-4 md:py-6 md:pb-6">{children}</main>
      <BottomNav isAdmin={isAdminEmail(owner.email)} logout={logout} />
    </div>
  );
}

function billingNotice(plan: string, b: ReturnType<typeof access>): { text: string; urgent: boolean } | null {
  const due = formatShopDate(b.dueAt);
  if (b.state === "locked" && b.pausedByBillie) return { text: "Billie is paused on your account. Please contact Billie.", urgent: true };
  if (b.state === "locked") return { text: "Billie is paused: your shops can't sell or make changes until you pay.", urgent: true };
  if (b.state === "grace") return { text: `Your Billie payment was due on ${due}. Pay by ${formatShopDate(b.lockAt)} to keep selling.`, urgent: true };
  if (plan === "none") return { text: `Welcome to Billie! Choose a plan by ${due} to keep using it.`, urgent: false };
  if (b.state === "due_soon") return { text: `Your Billie payment is due on ${due}.`, urgent: false };
  return null;
}
