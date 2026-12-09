"use client";
import { useFormStatus } from "react-dom";
import { useActionPending } from "./ActionForm";

export function SubmitButton({
  children,
  className = "btn-primary",
  pendingText = "Saving…",
}: {
  children: React.ReactNode;
  className?: string;
  pendingText?: string;
}) {
  const { pending: formPending } = useFormStatus();
  const actionPending = useActionPending();
  const pending = formPending || actionPending;
  return (
    <button type="submit" className={className} disabled={pending}>
      {pending ? pendingText : children}
    </button>
  );
}
