import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { updateMpesa } from "@/app/dashboard/shops/actions";

type Shop = {
  id: number;
  mpesaEnabled: boolean;
  mpesaEnv: "sandbox" | "production";
  mpesaType: "paybill" | "till";
  mpesaShortcode: string | null;
  mpesaTillNumber: string | null;
  mpesaConsumerKeyEnc: string | null;
};

export function MpesaSettings({ shop, callbackUrl }: { shop: Shop; callbackUrl: string }) {
  const saved = !!shop.mpesaConsumerKeyEnc;
  return (
    <ActionForm action={updateMpesa} className="space-y-3">
      <input type="hidden" name="id" value={shop.id} />
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" name="mpesaEnabled" defaultChecked={shop.mpesaEnabled} /> Send M-Pesa prompts to customers&apos; phones
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="mpesaType">Account type</label>
          <select className="input" id="mpesaType" name="mpesaType" defaultValue={shop.mpesaType}>
            <option value="till">Till number (Buy Goods)</option>
            <option value="paybill">Paybill</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="mpesaEnv">Mode</label>
          <select className="input" id="mpesaEnv" name="mpesaEnv" defaultValue={shop.mpesaEnv}>
            <option value="sandbox">Testing (sandbox)</option>
            <option value="production">Live</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="mpesaShortcode">Business short code</label>
          <input className="input" id="mpesaShortcode" name="mpesaShortcode" inputMode="numeric" defaultValue={shop.mpesaShortcode ?? ""} placeholder="e.g. 174379" />
          <p className="mt-1 text-xs text-slate-500">For a till, this is the store number Safaricom gave you.</p>
        </div>
        <div>
          <label className="label" htmlFor="mpesaTillNumber">Till number (tills only)</label>
          <input className="input" id="mpesaTillNumber" name="mpesaTillNumber" inputMode="numeric" defaultValue={shop.mpesaTillNumber ?? ""} />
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
        Get these from your app on the Safaricom developer portal. When applying to go live, give Safaricom this callback URL:
        <br />
        <code className="break-all">{callbackUrl}</code>
      </p>
      <SubmitButton>Save M-Pesa settings</SubmitButton>
    </ActionForm>
  );
}
