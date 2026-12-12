import Link from "next/link";
import { requireAdmin } from "@/lib/auth";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  await requireAdmin();
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <Link href="/admin" className="text-xl font-bold">Billie admin</Link>
          <Link href="/admin" className="text-sm text-slate-300 hover:text-white">Accounts</Link>
          <Link href="/admin/settings" className="text-sm text-slate-300 hover:text-white">M-Pesa for payments</Link>
          <Link href="/dashboard" className="ml-auto text-sm text-slate-300 hover:text-white">Back to my shop</Link>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
