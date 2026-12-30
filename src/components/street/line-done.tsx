"use client";

import { useOptimistic, useState, useTransition } from "react";

/** Pole „zrealizowane” jednego rozmiaru; zapisuje się od razu po kliknięciu. */
export function LineDone({
  done,
  label,
  save,
  children,
}: {
  done: boolean;
  label: string;
  save: (done: boolean) => Promise<void>;
  children: React.ReactNode;
}) {
  const [checked, setChecked] = useOptimistic(done);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <label className="flex cursor-pointer items-center gap-3 py-2.5">
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-accent"
        aria-label={`Zrealizowane: ${label}`}
        checked={checked}
        disabled={pending}
        onChange={(event) => {
          const next = event.target.checked;
          startTransition(async () => {
            setChecked(next);
            try {
              await save(next);
              setFailed(false);
            } catch {
              setFailed(true);
            }
          });
        }}
      />
      <span className="min-w-0 flex-1">
        {children}
        {failed ? (
          <span role="alert" className="field-error block">
            Nie zapisano. Sprawdź internet i spróbuj ponownie.
          </span>
        ) : null}
      </span>
    </label>
  );
}
