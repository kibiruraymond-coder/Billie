import { requireAdmin } from "@/lib/auth";
import { getPlatformSettings, billingCallbackUrl } from "@/lib/billing-store";
import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { adminUpdateMpesa } from "../actions";

export default async function AdminSettings() {
  await requireAdmin();
  const s = await getPlatformSettings();
  const saved = !!s?.mpesaConsumerKeyEnc;
  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">M-Pesa for Billie payments</h1>
      <p className="text-sm text-slate-600">
        Shop owners pay Billie into this account. Use the keys from Billie&apos;s own app on the Safaricom developer portal.
      </p>
      <ActionForm action={adminUpdateMpesa} className="card space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="mpesaType">Account type</label>
            <select className="input" id="mpesaType" name="mpesaType" defaultValue={s?.mpesaType ?? "till"}>
              <option value="till">Till number (Buy Goods)</option>
              <option value="paybill">Paybill</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="mpesaEnv">Mode</label>
            <select className="input" id="mpesaEnv" name="mpesaEnv" defaultValue={s?.mpesaEnv ?? "sandbox"}>
              <option value="sandbox">Testing (sandbox)</option>
              <option value="production">Live</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="mpesaShortcode">Business short code</label>
            <input className="input" id="mpesaShortcode" name="mpesaShortcode" inputMode="numeric" defaultValue={s?.mpesaShortcode ?? ""} />
            <p className="mt-1 text-xs text-slate-500">For a till, the store number.</p>
          </div>
          <div>
            <label className="label" htmlFor="mpesaTillNumber">Till number (tills only)</label>
            <input className="input" id="mpesaTillNumber" name="mpesaTillNumber" inputMode="numeric" defaultValue={s?.mpesaTillNumber ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="consumerKey">Consumer key</label>
            <input className="input" id="consumerKey" name="consumerKey" autoComplete="off" placeholder={saved ? "Saved. Leave blank to keep." : ""} />
          </div>
          <div>
            <label className="label" htmlFor="consumerSecret">Consumer secret</label>
            <input className="input" id="consumerSecret" name="consumerSecret" type="password" autoComplete="off" placeholder={saved ? "Saved. Leave blank to keep." : ""} />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="passkey">Passkey</label>
            <input className="input" id="passkey" name="passkey" type="password" autoComplete="off" placeholder={saved ? "Saved. Leave blank to keep." : ""} />
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Payment results come back to: <code className="break-all">{billingCallbackUrl()}</code>
        </p>
        <SubmitButton>Save</SubmitButton>
      </ActionForm>
    </div>
  );
}
