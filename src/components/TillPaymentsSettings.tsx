import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { registerTillPaymentsAction } from "@/app/dashboard/shops/actions";
import { formatShopTime } from "@/lib/time";

type Shop = { id: number; mpesaEnabled: boolean; c2bRegisteredAt: Date | null; c2bRegisteredUrl: string | null };

/** Turns on "customer pays to the till, Billie shows their name" (Safaricom C2B). */
export function TillPaymentsSettings({ shop, confirmationUrl }: { shop: Shop; confirmationUrl: string }) {
  const registered = !!shop.c2bRegisteredAt;
  const moved = registered && shop.c2bRegisteredUrl !== confirmationUrl.slice(0, 255);
  return (
    <ActionForm action={registerTillPaymentsAction} className="mt-6 space-y-3 rounded-lg border border-slate-200 p-4">
      <input type="hidden" name="id" value={shop.id} />
      <h3 className="font-semibold">Payments straight to the till</h3>
      <p className="text-sm text-slate-600">
        When a customer pays to your till or paybill from their own phone, Safaricom tells Billie at once. The cashier sees the
        customer&apos;s name and amount on the till and taps it to finish the sale, with no code to type. Your Safaricom app needs
        the <b>C2B</b> product approved.
      </p>
      {registered ? (
        <p className={`rounded p-2 text-sm ${moved ? "bg-amber-100 text-amber-900" : "bg-teal-50 text-teal-800"}`}>
          {moved
            ? "Billie's web address has changed since this was turned on. Press the button again so Safaricom sends payments to the new address."
            : `On since ${formatShopTime(shop.c2bRegisteredAt!)}.`}
        </p>
      ) : (
        <p className="rounded bg-slate-100 p-2 text-sm text-slate-600">Not turned on yet.</p>
      )}
      <p className="text-xs text-slate-500">
        On a live till, Safaricom may only let you set this address once. If you are moving Billie to your own domain soon, do that
        first. If it says the URL is already registered, ask Safaricom (apisupport@safaricom.co.ke) to clear it for your short code.
      </p>
      <SubmitButton>{registered ? "Send address to Safaricom again" : "Turn on with Safaricom"}</SubmitButton>
    </ActionForm>
  );
}
