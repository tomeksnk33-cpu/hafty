"use client";

import { useState, useTransition } from "react";

/** Nazwa z przyciskiem „Zmień nazwę”. `save` zwraca komunikat błędu albo null. */
export function Rename({
  name,
  save,
  className = "",
}: {
  name: string;
  save: (name: string) => Promise<string | null>;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (draft === null) {
    return (
      <span className="flex min-w-0 items-baseline gap-2">
        <span className={`min-w-0 break-words ${className}`}>{name}</span>
        <button
          type="button"
          title="Zmień nazwę"
          aria-label={`Zmień nazwę: ${name}`}
          className="shrink-0 text-sm text-muted hover:text-ink print:hidden"
          onClick={() => setDraft(name)}
        >
          ✎
        </button>
      </span>
    );
  }

  return (
    <form
      className="flex w-full flex-wrap items-center gap-2 print:hidden"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => {
          const problem = await save(draft);
          setError(problem);
          if (!problem) setDraft(null);
        });
      }}
    >
      <input
        autoFocus
        className="input min-w-0 flex-1 basis-32"
        aria-label="Nowa nazwa"
        maxLength={120}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      <button type="submit" className="btn-primary" disabled={pending}>
        Zapisz
      </button>
      <button
        type="button"
        className="btn-secondary"
        onClick={() => {
          setDraft(null);
          setError(null);
        }}
      >
        Anuluj
      </button>
      {error ? <p className="field-error w-full">{error}</p> : null}
    </form>
  );
}
