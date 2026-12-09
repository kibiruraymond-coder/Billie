import Link from "next/link";
import { notFound } from "next/navigation";
import { getOwnedShop, requireOwner } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { ShopFields } from "@/components/ShopFields";
import { updateShop } from "../actions";

export default async function ShopSettings({ params }: PageProps<"/dashboard/shops/[id]">) {
  const owner = await requireOwner();
  const shop = await getOwnedShop(owner.id, Number((await params).id));
  if (!shop) notFound();
  return (
    <section className="card mx-auto max-w-lg">
      <Link href="/dashboard/shops" className="text-sm text-teal-700">← Shops</Link>
      <h1 className="mb-4 mt-2 text-xl font-semibold">{shop.name} settings</h1>
      <ActionForm action={updateShop} className="space-y-4">
        <input type="hidden" name="id" value={shop.id} />
        <ShopFields s={shop} />
        <SubmitButton>Save</SubmitButton>
      </ActionForm>
      <p className="mt-4 text-xs text-slate-500">M-Pesa and KRA eTIMS settings will appear here in the next step.</p>
    </section>
  );
}
