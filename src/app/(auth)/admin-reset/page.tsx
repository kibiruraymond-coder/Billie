import { ActionForm } from "@/components/ActionForm";
import { PasswordInput } from "@/components/PasswordInput";
import { SubmitButton } from "@/components/SubmitButton";
import { adminReset } from "../actions";

export default function AdminResetPage() {
  return (
    <div className="card">
      <h1 className="mb-1 text-xl font-semibold">Billie admin: set a new password</h1>
      <p className="mb-4 text-sm text-slate-500">
        For Billie&apos;s own admin only. You need the reset code you put in BILLIE_ADMIN_RESET_CODE in the hosting settings.
        Remove that setting again once you are in.
      </p>
      <ActionForm action={adminReset} className="space-y-4">
        <div>
          <label className="label" htmlFor="email">Admin email</label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div>
          <label className="label" htmlFor="code">Reset code</label>
          <PasswordInput id="code" name="code" autoComplete="off" required />
        </div>
        <div>
          <label className="label" htmlFor="password">New password</label>
          <PasswordInput id="password" name="password" autoComplete="new-password" minLength={8} required />
        </div>
        <SubmitButton className="btn-primary w-full" pendingText="Saving…">Set password and open admin</SubmitButton>
      </ActionForm>
    </div>
  );
}
