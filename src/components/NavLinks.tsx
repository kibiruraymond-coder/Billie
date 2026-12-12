"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/dashboard", label: "Overview" },
  { href: "/dashboard/sales", label: "Sales" },
  { href: "/dashboard/shifts", label: "Shift reports" },
  { href: "/dashboard/products", label: "Products" },
  { href: "/dashboard/stock", label: "Stock" },
  { href: "/dashboard/staff", label: "Staff" },
  { href: "/dashboard/shops", label: "Shops" },
  { href: "/dashboard/billing", label: "Billing" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto">
      {links.map((l) => {
        const active = l.href === "/dashboard" ? pathname === l.href : pathname.startsWith(l.href);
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
