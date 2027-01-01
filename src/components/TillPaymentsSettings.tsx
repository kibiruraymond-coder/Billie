import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { checkTillAddressAction, registerTillPaymentsAction } from "@/app/dashboard/shops/actions";
import { formatShopTime } from "@/lib/time";
import { tillConnection, type TillConnectionShop } from "@/lib/till-connection";

type Shop = TillConnectionShop & { id: number };

/** Connects "customer pays to the till, Billie shows their name" (Safaricom C2B). */
export function TillPaymentsSettings({ shop, confirmationUrl, lastPaymentAt }: { shop: Shop; confirmationUrl: string; lastPaymentAt: Date | null }) {
  const state = tillConnection(shop, confirmationUrl);
  const registered = state !== "none";
  // A payment that arrived after connecting proves it works, even without a record of which till it was for.
  const heard = !!lastPaymentAt && !!shop.c2bRegisteredAt && lastPaymentAt > shop.c2bRegisteredAt;
  const till = shop.mpesaType === "till" ? shop.mpesaTillNumber : null;
  return (
    <div className="mt-6 space-y-3 rounded-lg border border-slate-200 p-4">
    <ActionForm action={registerTillPaymentsAction} className="space-y-3">
      <input type="hidden" name="id" value={shop.id} />
      <h3 className="font-semibold">M-Pesa &quot;Paid to till&quot;</h3>
      {(till || shop.mpesaShortcode) && (
        <p className="text-sm text-slate-600">
          {till && <>till <b>{till}</b></>}
          {till && shop.mpesaShortcode && " · "}
          {shop.mpesaShortcode && <>{shop.mpesaType === "till" ? "store number" : "paybill"} <b>{shop.mpesaShortcode}</b></>}
        </p>
      )}
      {(state === "ok" || (state === "unverified" && heard)) && (
        <p className="text-sm text-slate-600">
          <span className="mr-1 inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800">Connected</span>
          since {formatShopTime(shop.c2bRegisteredAt!)}. Payments to the till appear on the till screen with the customer&apos;s name.
        </p>
      )}
      {state === "moved" && (
        <Warning>Billie&apos;s web address has changed since this was connected. Press <b>Connect again</b> so Safaricom sends payments to the new address.</Warning>
      )}
      {state === "changed" && (
        <Warning>
          The till, store number or mode has changed since this was connected, so payments to this till do <b>not</b> reach Billie. Check the
          numbers above, then press <b>Connect again</b>.
        </Warning>
      )}
      {state === "testing" && (
        <Warning>
          M-Pesa is in <b>Testing (sandbox)</b> mode. Real payments never reach Billie in this mode. Change Mode to Live above with your live
          keys, save, then press <b>Connect again</b>.
        </Warning>
      )}
      {state === "unverified" && !heard && (
        <Warning>
          Connected {formatShopTime(shop.c2bRegisteredAt!)}, but Billie did not keep a record of which till that was for, and no payment has
          arrived since. Use <b>Check connection</b> below.
        </Warning>
      )}
      {registered && (
        <p className="text-sm text-slate-600">
          Last payment that reached Billie: <b>{lastPaymentAt ? formatShopTime(lastPaymentAt) : "none yet"}</b>
        </p>
      )}
      {shop.mpesaType === "till" && !!shop.mpesaShortcode && (!shop.mpesaTillNumber || shop.mpesaTillNumber === shop.mpesaShortcode) && (
        <Warning>
          Check the store number. Safaricom usually gives a till two different numbers: the till number customers pay to, and a store number.
          The short code above should be the store number.
        </Warning>
      )}
      {!registered && (
        <p className="text-sm text-slate-600">
          <span className="mr-1 inline-block rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-600">Not connected</span>
          Once connected, when a customer pays to your till from their own phone, their name and amount show on the till with no code
          to type. Your Safaricom app needs the <b>C2B</b> product approved.
        </p>
      )}
      <p className="text-xs text-slate-500">
        Safaricom keeps one address per store number. In URL Management on the Safaricom developer portal, the Confirmation address
        should be:
        <br />
        <code className="break-all">{confirmationUrl}</code>
      </p>
      <SubmitButton>{registered ? "Connect again" : "Connect till payments"}</SubmitButton>
    </ActionForm>
    {registered && (
      <ActionForm action={checkTillAddressAction} className="space-y-2 border-t border-slate-200 pt-3">
        <input type="hidden" name="id" value={shop.id} />
        <p className="text-sm text-slate-600">Payments not showing? Check that nothing is blocking Safaricom from reaching Billie.</p>
        <SubmitButton className="btn-secondary" pendingText="Checking…">Check connection</SubmitButton>
      </ActionForm>
    )}
    </div>
  );
}

function Warning({ children }: { children: React.ReactNode }) {
  return <p className="rounded bg-amber-100 p-2 text-sm text-amber-900">{children}</p>;
}
