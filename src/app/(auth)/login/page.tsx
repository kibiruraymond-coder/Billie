import Link from "next/link";
import { ActionForm } from "@/components/ActionForm";
import { PasswordInput } from "@/components/PasswordInput";
import { SubmitButton } from "@/components/SubmitButton";
import { login } from "../actions";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const next = (await searchParams).next;
  return (
    <div className="card">
      <h1 className="mb-4 text-xl font-semibold">Owner log in</h1>
      <ActionForm action={login} className="space-y-4">
        {typeof next === "string" && <input type="hidden" name="next" value={next} />}
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input className="input" id="email" name="email" type="email" autoComplete="email" required />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <PasswordInput id="password" name="password" autoComplete="current-password" required />
        </div>
        <SubmitButton className="btn-primary w-full" pendingText="Logging in…">Log in</SubmitButton>
      </ActionForm>
      <p className="mt-4 text-center text-sm text-slate-600">
        New to Billie? <Link className="font-semibold text-teal-700" href="/signup">Create an account</Link>
      </p>
      <p className="mt-2 text-center text-sm text-slate-600">
        Cashier? <Link className="font-semibold text-teal-700" href="/pos">Go to the till</Link>
      </p>
    </div>
  );
}
