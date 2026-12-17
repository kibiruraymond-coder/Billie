"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/customers", label: "Customers" },
  { href: "/admin/renewals", label: "Renewals" },
  { href: "/admin/payments", label: "Payments" },
  { href: "/admin/settings", label: "M-Pesa for payments" },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="flex flex-wrap gap-1 md:flex-nowrap md:overflow-x-auto">
      {links.map((l) => {
        const active =
          l.href === "/admin" ? pathname === l.href : pathname.startsWith(l.href) || (l.href === "/admin/customers" && pathname.startsWith("/admin/owners"));
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${active ? "bg-white text-slate-900" : "text-slate-300 hover:bg-slate-700 hover:text-white"}`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
