import Link from "next/link";
import { getBackOffice } from "@/lib/current-shop";
import { NavLinks } from "@/components/NavLinks";
import { ShopSwitcher } from "@/components/ShopSwitcher";
import { logout } from "../(auth)/actions";

export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const { owner, shops, shop } = await getBackOffice();
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/dashboard" className="text-xl font-bold text-teal-700">Billie</Link>
          <span className="hidden text-sm text-slate-500 sm:inline">{owner.businessName}</span>
          {shops.length > 1 && <ShopSwitcher shops={shops} currentId={shop.id} />}
          <div className="ml-auto flex items-center gap-2">
            <Link href="/pos" className="btn-primary">Open till</Link>
            <form action={logout}>
              <button className="btn-secondary" type="submit">Log out</button>
            </form>
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-4 pb-2">
          <NavLinks />
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
