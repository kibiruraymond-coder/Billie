"use client";
import { usePathname } from "next/navigation";
import { switchShop } from "@/app/dashboard/actions";

export function ShopSwitcher({ shops, currentId }: { shops: { id: number; name: string }[]; currentId: number }) {
  const pathname = usePathname();
  return (
    <form action={switchShop}>
      <input type="hidden" name="back" value={pathname} />
      <select
        name="shopId"
        defaultValue={currentId}
        aria-label="Shop"
        className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm"
        onChange={(e) => e.currentTarget.form?.requestSubmit()}
      >
        {shops.map((s) => (
          <option key={s.id} value={s.id}>{s.name}</option>
        ))}
      </select>
    </form>
  );
}
