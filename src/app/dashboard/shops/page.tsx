import Link from "next/link";
import { getBackOffice } from "@/lib/current-shop";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { ShopFields } from "@/components/ShopFields";
import { addShop } from "./actions";

export default async function ShopsPage() {
  const { shops } = await getBackOffice();
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section className="card">
        <h1 className="mb-4 text-xl font-semibold">Your shops</h1>
        <ul className="divide-y divide-slate-100">
          {shops.map((s) => (
            <li key={s.id} className="flex items-center justify-between py-3">
              <div>
                <div className="font-medium">{s.name}</div>
                <div className="text-xs text-slate-500">
                  {[s.location, s.kraPin && `KRA PIN ${s.kraPin}`].filter(Boolean).join(" · ") || "No details yet"}
                </div>
              </div>
              <Link className="btn-secondary" href={`/dashboard/shops/${s.id}`}>Settings</Link>
            </li>
          ))}
        </ul>
      </section>
      <aside className="card h-fit">
        <h2 className="mb-1 font-semibold">Add another shop</h2>
        <p className="mb-3 text-xs text-slate-500">Each shop has its own stock, staff, till and receipts.</p>
        <ActionForm action={addShop} resetOnSuccess className="space-y-3">
          <ShopFields />
          <SubmitButton>Add shop</SubmitButton>
        </ActionForm>
      </aside>
    </div>
  );
}
