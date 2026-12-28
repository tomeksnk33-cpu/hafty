"use client";

import { useActionState } from "react";

import type { SendState } from "@/app/street-autonomy/zlecenia/actions";

export function SendOrderForm({
  action,
  email,
  again,
}: {
  action: (previous: SendState, formData: FormData) => Promise<SendState>;
  email: string;
  again: boolean;
}) {
  const [state, submit, pending] = useActionState(action, null);

  return (
    <form action={submit} className="space-y-3">
      <label className="block">
        <span className="field-label">Adres e-mail</span>
        <input key={email} className="input" name="email" inputMode="email" defaultValue={email} />
      </label>
      <button type="submit" className="btn-secondary w-full" disabled={pending}>
        {pending ? "Wysyłam…" : again ? "Wyślij ponownie" : "Wyślij"}
      </button>
      {state && "error" in state ? (
        <p role="alert" className="field-error break-words">
          {state.error}
        </p>
      ) : null}
      {state && "sentTo" in state && !pending ? (
        <p role="status" className="text-sm break-words">
          ✓ Wysłano na {state.sentTo}
        </p>
      ) : null}
    </form>
  );
}
