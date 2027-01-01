import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { PasswordInput } from "@/components/PasswordInput";
import { SubmitButton } from "@/components/SubmitButton";
import { signup } from "../actions";

export default function SignupPage() {
  return (
    <div className="card">
      <h1 className="mb-4 text-xl font-semibold">Create your Billie account</h1>
      <ActionForm action={signup} className="space-y-4">
        <div>
          <label className="label" htmlFor="name">Your name</label>
          <input className="input" id="name" name="name" autoComplete="name" required />
        </div>
        <div>
          <label className="label" htmlFor="businessName">Business name</label>
          <input className="input" id="businessName" name="businessName" required />
        </div>
        <div>
          <label className="label" htmlFor="shopName">First shop name</label>
          <input className="input" id="shopName" name="shopName" placeholder="e.g. Kibiru Mini Mart, Thika Road" required />
          <p className="mt-1 text-xs text-slate-500">You can add more shops later.</p>
        </div>
        <div>
          <label className="label" htmlFor="phone">Phone (optional)</label>
          <input className="input" id="phone" name="phone" type="tel" placeholder="07XX XXX XXX" />
        </div>
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <PasswordInput id="password" name="password" autoComplete="new-password" minLength={8} required />
        </div>
        <SubmitButton className="btn-primary w-full" pendingText="Creating…">Create account</SubmitButton>
      </ActionForm>
      <p className="mt-4 text-center text-sm text-slate-600">
        Already have an account? <Link className="font-semibold text-teal-700" href="/login">Log in</Link>
      </p>
    </div>
  );
}
