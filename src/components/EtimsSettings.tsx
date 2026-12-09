import { ActionForm } from "@/components/ActionForm";
import { SubmitButton } from "@/components/SubmitButton";
import { updateEtims } from "@/app/dashboard/shops/actions";

type Shop = {
  id: number;
  kraPin: string | null;
  etimsEnabled: boolean;
  etimsEnv: "sandbox" | "production";
  etimsBranchId: string;
  etimsDeviceSerial: string | null;
  etimsDefaultItemClass: string | null;
  etimsCmcKeyEnc: string | null;
  etimsSdcId: string | null;
};

export function EtimsSettings({ shop }: { shop: Shop }) {
  const connected = shop.etimsEnabled && !!shop.etimsCmcKeyEnc;
  return (
    <ActionForm action={updateEtims} className="space-y-3">
      <input type="hidden" name="id" value={shop.id} />
      <p className={`rounded-lg px-3 py-2 text-sm ${connected ? "bg-teal-50 text-teal-800" : "bg-slate-100 text-slate-600"}`}>
        {connected ? `Connected to KRA (${shop.etimsEnv === "production" ? "live" : "testing"})${shop.etimsSdcId ? `, SCU ${shop.etimsSdcId}` : ""}.` : "Not connected to KRA eTIMS."}
      </p>
      <label className="flex items-center gap-2 font-medium">
        <input type="checkbox" name="etimsEnabled" defaultChecked={shop.etimsEnabled} /> Send every sale to KRA eTIMS
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="etimsEnv">Mode</label>
          <select className="input" id="etimsEnv" name="etimsEnv" defaultValue={shop.etimsEnv}>
            <option value="sandbox">Testing (sandbox)</option>
            <option value="production">Live</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="etimsBranchId">Branch ID</label>
          <input className="input" id="etimsBranchId" name="etimsBranchId" inputMode="numeric" maxLength={2} defaultValue={shop.etimsBranchId} />
        </div>
        <div>
          <label className="label" htmlFor="etimsDeviceSerial">Device serial number</label>
          <input className="input" id="etimsDeviceSerial" name="etimsDeviceSerial" defaultValue={shop.etimsDeviceSerial ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor="etimsDefaultItemClass">Default KRA item class code</label>
          <input className="input" id="etimsDefaultItemClass" name="etimsDefaultItemClass" inputMode="numeric" maxLength={10} defaultValue={shop.etimsDefaultItemClass ?? ""} />
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Uses the KRA PIN above ({shop.kraPin || "not set"}). The device serial number comes from your OSCU registration on the KRA eTIMS portal.
      </p>
      <SubmitButton pendingText="Connecting…">Save and connect</SubmitButton>
    </ActionForm>
  );
}
