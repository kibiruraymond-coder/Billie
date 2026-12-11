import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getBackOffice } from "@/lib/current-shop";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { addStaff, resetPin, setStaffActive } from "./actions";

export default async function StaffPage() {
  const { owner, shops, shop } = await getBackOffice();
  const people = await db.select().from(schema.staff).where(eq(schema.staff.ownerId, owner.id)).orderBy(schema.staff.name);
  const shopName = new Map(shops.map((s) => [s.id, s.name]));

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
      <section className="card">
        <h1 className="mb-1 text-xl font-semibold">Staff</h1>
        <p className="mb-4 text-sm text-slate-500">
          Cashiers unlock the till with their PIN, open it with a cash float, sell, and close it with a cash count that prints their end-of-day report.
          They can void their own sales from the open till if you allow it in the shop settings (on by default). They can&apos;t change prices, give discounts, manage stock or products, or see profit, other cashiers&apos; sales or other days.
          Managers can also approve voids and see all of today&apos;s sales on the till. You can also sell yourself without adding a staff account.
        </p>
        {people.length === 0 ? (
          <p className="text-sm text-slate-500">No staff yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-40">
                  <div className={`font-medium ${p.active ? "" : "text-slate-400 line-through"}`}>{p.name}</div>
                  <div className="text-xs text-slate-500">
                    {p.role === "manager" ? "Manager" : "Cashier"}
                    {shops.length > 1 && ` · ${shopName.get(p.shopId)}`}
                  </div>
                </div>
                <ActionForm action={resetPin} resetOnSuccess className="flex items-center gap-2 text-sm">
                  <input type="hidden" name="id" value={p.id} />
                  <input name="pin" inputMode="numeric" pattern="\d{4,6}" placeholder="New PIN" aria-label={`New PIN for ${p.name}`} className="w-24 rounded border border-slate-300 px-2 py-1" />
                  <SubmitButton className="btn-secondary px-2! py-1!">Change PIN</SubmitButton>
                </ActionForm>
                <form action={setStaffActive} className="ml-auto">
                  <input type="hidden" name="id" value={p.id} />
                  <input type="hidden" name="active" value={p.active ? "0" : "1"} />
                  <button className={p.active ? "btn-danger" : "btn-secondary"} type="submit">
                    {p.active ? "Remove access" : "Restore access"}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
      <aside className="card h-fit">
        <h2 className="mb-3 font-semibold">Add staff</h2>
        <ActionForm action={addStaff} resetOnSuccess className="space-y-3">
          <div>
            <label className="label" htmlFor="name">Name</label>
            <input className="input" id="name" name="name" required />
          </div>
          <div>
            <label className="label" htmlFor="role">Role</label>
            <select className="input" id="role" name="role">
              <option value="cashier">Cashier</option>
              <option value="manager">Manager</option>
            </select>
          </div>
          {shops.length > 1 ? (
            <div>
              <label className="label" htmlFor="shopId">Shop</label>
              <select className="input" id="shopId" name="shopId" defaultValue={shop.id}>
                {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
          ) : (
            <input type="hidden" name="shopId" value={shop.id} />
          )}
          <div>
            <label className="label" htmlFor="pin">PIN (4 to 6 digits)</label>
            <input className="input" id="pin" name="pin" inputMode="numeric" pattern="\d{4,6}" required />
          </div>
          <SubmitButton>Add staff</SubmitButton>
        </ActionForm>
      </aside>
    </div>
  );
}
