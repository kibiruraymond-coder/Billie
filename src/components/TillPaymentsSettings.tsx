import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { registerTillPaymentsAction } from "@/app/dashboard/shops/actions";
import { formatShopTime } from "@/lib/time";

type Shop = {
  id: number;
  mpesaEnabled: boolean;
  mpesaType: "paybill" | "till";
  mpesaShortcode: string | null;
  mpesaTillNumber: string | null;
  c2bRegisteredAt: Date | null;
  c2bRegisteredUrl: string | null;
};

/** Connects "customer pays to the till, Billie shows their name" (Safaricom C2B). */
export function TillPaymentsSettings({ shop, confirmationUrl }: { shop: Shop; confirmationUrl: string }) {
  const registered = !!shop.c2bRegisteredAt;
  const moved = registered && shop.c2bRegisteredUrl !== confirmationUrl.slice(0, 255);
  const till = shop.mpesaType === "till" ? shop.mpesaTillNumber : null;
  return (
    <ActionForm action={registerTillPaymentsAction} className="mt-6 space-y-3 rounded-lg border border-slate-200 p-4">
      <input type="hidden" name="id" value={shop.id} />
      <h3 className="font-semibold">M-Pesa &quot;Paid to till&quot;</h3>
      {(till || shop.mpesaShortcode) && (
        <p className="text-sm text-slate-600">
          {till && <>till <b>{till}</b></>}
          {till && shop.mpesaShortcode && " · "}
          {shop.mpesaShortcode && <>{shop.mpesaType === "till" ? "store number" : "paybill"} <b>{shop.mpesaShortcode}</b></>}
        </p>
      )}
      {registered && !moved && (
        <p className="text-sm text-slate-600">
          <span className="mr-1 inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800">Connected</span>
          since {formatShopTime(shop.c2bRegisteredAt!)}. Payments to the till appear on the till screen with the customer&apos;s name.
        </p>
      )}
      {moved && (
        <p className="rounded bg-amber-100 p-2 text-sm text-amber-900">
          Billie&apos;s web address has changed since this was connected. Press <b>Connect again</b> so Safaricom sends payments to the new address.
        </p>
      )}
      {!registered && (
        <p className="text-sm text-slate-600">
          <span className="mr-1 inline-block rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-600">Not connected</span>
          Once connected, when a customer pays to your till from their own phone, their name and amount show on the till with no code
          to type. Your Safaricom app needs the <b>C2B</b> product approved.
        </p>
      )}
      <p className="text-xs text-slate-500">
        On a live till, Safaricom may only let you connect once. If you are moving Billie to your own domain soon, do that first. If it
        says the URL is already registered, ask Safaricom (apisupport@safaricom.co.ke) to clear it for your short code.
      </p>
      <SubmitButton>{registered ? "Connect again" : "Connect till payments"}</SubmitButton>
    </ActionForm>
  );
}
