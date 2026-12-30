"use client";

import { useActionState } from "react";

import type { NotesState } from "@/app/street-autonomy/zlecenia/actions";

export function WorkNotesForm({
  action,
  notes,
}: {
  action: (previous: NotesState, formData: FormData) => Promise<NotesState>;
  notes: string;
}) {
  const [state, submit, pending] = useActionState(action, null);

  return (
    <form action={submit} className="space-y-3">
      {/* Po błędzie zostaje wpisany tekst, a nie ostatnio zapisany. */}
      <textarea
        key={state?.text ?? notes}
        name="workNotes"
        rows={4}
        className="input"
        aria-label="Uwagi do realizacji"
        placeholder="np. brakuje 2 szt. w rozmiarze L"
        defaultValue={state?.text ?? notes}
      />
      <button type="submit" className="btn-secondary w-full" disabled={pending}>
        {pending ? "Zapisuję…" : "Zapisz uwagi"}
      </button>
      {state?.error ? (
        <p role="alert" className="field-error">
          {state.error}
        </p>
      ) : null}
      {state && !state.error && !pending ? (
        <p role="status" className="text-sm">
          ✓ Zapisano
        </p>
      ) : null}
    </form>
  );
}
