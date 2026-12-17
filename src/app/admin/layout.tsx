import Link from "next/link";
import { redirect } from "next/navigation";
import { getOwner } from "@/lib/auth";
import { adminEmails, isAdminEmail } from "@/lib/billing-store";
import { AdminNav } from "@/components/AdminNav";

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const owner = await getOwner();
  if (!owner) redirect("/login?next=/admin");
  if (!isAdminEmail(owner.email)) {
    // Only signed-in owners get here, and they only see their own email.
    const set = adminEmails().length > 0;
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <div className="card space-y-3">
          <h1 className="text-xl font-semibold">Billie admin</h1>
          <p className="text-sm text-slate-700">
            You are logged in as <b>{owner.email}</b>, which is not a Billie admin.
          </p>
          <p className="text-sm text-slate-500">
            {set
              ? "The server has a list of admin emails, but this one isn't on it. Check the spelling in BILLIE_ADMIN_EMAILS, or log in with the email that is on it."
              : "The server can't see BILLIE_ADMIN_EMAILS yet. Add it in the hosting settings and restart or redeploy the app."}
          </p>
          <Link href="/dashboard" className="btn-secondary inline-block">Back to my shop</Link>
        </div>
      </main>
    );
  }
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 pt-3 pb-2">
          <Link href="/admin" className="text-xl font-bold">Billie admin</Link>
          <span className="hidden text-sm text-slate-400 sm:inline">Everyone who uses Billie</span>
          <Link href="/dashboard" className="ml-auto text-sm text-slate-300 hover:text-white">Back to my shop</Link>
        </div>
        <div className="mx-auto max-w-6xl px-4 pb-2">
          <AdminNav />
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-3 py-4 sm:px-4 md:py-6">{children}</main>
    </div>
  );
}
