import Link from "next/link";
import { notFound } from "next/navigation";
import { getOwnedShop, requireOwner } from "@/lib/auth";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { ShopFields } from "@/components/ShopFields";
import { MpesaSettings } from "@/components/MpesaSettings";
import { EtimsSettings } from "@/components/EtimsSettings";
import { callbackUrl } from "@/lib/mpesa-payments";
import { c2bUrls, lastTillPaymentAt } from "@/lib/till-payments";
import { TillPaymentsSettings } from "@/components/TillPaymentsSettings";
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
      <h2 className="mb-3 mt-8 text-lg font-semibold">M-Pesa</h2>
      <MpesaSettings shop={shop} callbackUrl={callbackUrl()} />
      <TillPaymentsSettings shop={shop} confirmationUrl={c2bUrls(shop.id).confirmation} lastPaymentAt={await lastTillPaymentAt(shop.id)} />
      <h2 className="mb-3 mt-8 text-lg font-semibold">KRA eTIMS</h2>
      <EtimsSettings shop={shop} />
    </section>
  );
}
