"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const tabs = [
  { href: "/dashboard", label: "Home", icon: "🏠" },
  { href: "/dashboard/sales", label: "Sales", icon: "🧾" },
  { href: "/dashboard/products", label: "Products", icon: "🏷️" },
  { href: "/dashboard/stock", label: "Stock", icon: "📦" },
];

const more = [
  { href: "/dashboard/stock/report", label: "Products report", icon: "📊" },
  { href: "/dashboard/shifts", label: "Shift reports", icon: "🕒" },
  { href: "/dashboard/staff", label: "Staff", icon: "👥" },
  { href: "/dashboard/shops", label: "Shops and settings", icon: "🏪" },
  { href: "/dashboard/billing", label: "Billing", icon: "💳" },
];

const isActive = (pathname: string, href: string) => (href === "/dashboard" ? pathname === href : pathname.startsWith(href));

/** Phones only: app-style tabs fixed to the bottom of the screen, with the rest under "More". */
export function BottomNav({ isAdmin, logout }: { isAdmin: boolean; logout: () => Promise<void> }) {
  const pathname = usePathname();
  // The "More" sheet closes by itself once a link in it moves to another page.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (o: boolean) => setOpenOn(o ? pathname : null);
  const moreActive = more.some((m) => isActive(pathname, m.href));

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/40 md:hidden" onClick={() => setOpen(false)}>
          <nav
            aria-label="More pages"
            className="w-full rounded-t-2xl bg-white p-2 pb-[max(5rem,calc(4.5rem+env(safe-area-inset-bottom)))] shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {more.map((m) => (
              <Link
                key={m.href}
                href={m.href}
                className={`flex items-center gap-3 rounded-lg px-4 py-3 text-base ${isActive(pathname, m.href) ? "bg-teal-50 font-semibold text-teal-800" : "text-slate-800"}`}
              >
                <span aria-hidden>{m.icon}</span> {m.label}
              </Link>
            ))}
            {isAdmin && (
              <Link href="/admin" className="flex items-center gap-3 rounded-lg px-4 py-3 text-base text-slate-800">
                <span aria-hidden>🛠️</span> Billie admin
              </Link>
            )}
            <form action={logout} className="mt-1 border-t border-slate-100 pt-1">
              <button type="submit" className="flex w-full items-center gap-3 rounded-lg px-4 py-3 text-left text-base text-red-700">
                <span aria-hidden>↩</span> Log out
              </button>
            </form>
          </nav>
        </div>
      )}
      <nav
        aria-label="Main"
        className="no-print fixed inset-x-0 bottom-0 z-50 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {tabs.map((t) => {
          const active = isActive(pathname, t.href) && !open;
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 text-xs ${active ? "font-semibold text-teal-700" : "text-slate-600"}`}
            >
              <span aria-hidden className="text-xl leading-none">{t.icon}</span>
              {t.label}
            </Link>
          );
        })}
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={`flex flex-col items-center gap-0.5 py-2 text-xs ${open || moreActive ? "font-semibold text-teal-700" : "text-slate-600"}`}
        >
          <span aria-hidden className="text-xl leading-none">☰</span>
          More
        </button>
      </nav>
    </>
  );
}
