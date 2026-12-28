"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/sales", label: "Sales" },
  { href: "/dashboard/shifts", label: "Shift reports" },
  { href: "/dashboard/products", label: "Products" },
  { href: "/dashboard/stock", label: "Stock" },
  { href: "/dashboard/stock/report", label: "Products report" },
  { href: "/dashboard/staff", label: "Staff" },
  { href: "/dashboard/shops", label: "Shops" },
  { href: "/dashboard/billing", label: "Billing" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto">
      {links.map((l) => {
        // The longest matching link wins, so "Products report" doesn't also light up "Stock".
        const best = links.filter((x) => (x.href === "/dashboard" ? pathname === x.href : pathname.startsWith(x.href))).sort((a, b) => b.href.length - a.href.length)[0];
        const active = best?.href === l.href;
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${
              active ? "bg-teal-700 text-white" : "text-slate-700 hover:bg-slate-200"
            }`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
