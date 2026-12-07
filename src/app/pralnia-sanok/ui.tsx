import Link from "next/link";

import { formatDate } from "@/lib/format";
import { dayDate } from "@/lib/sanok/data";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Komunikat po zapisie (?ok=…) albo błąd (?blad=…). */
export function Flash({ search }: { search: Search }) {
  const ok = one(search.ok);
  const err = one(search.blad);
  if (!ok && !err) return null;
  return (
    <p
      role={err ? "alert" : "status"}
      className={`mb-4 rounded-lg border px-4 py-3 text-base font-medium ${
        err ? "border-accent/40 bg-accent-soft text-accent" : "border-[#15803d]/40 bg-[#15803d]/10 text-[#15803d]"
      }`}
    >
      {err ? err : `✓ ${ok}`}
    </p>
  );
}

const shift = (day: string, n: number) => {
  const d = dayDate(day);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Wybór dnia: ← dzień →, pole daty. */
export function DayNav({ day, path }: { day: string; path: string }) {
  return (
    <form method="get" action={path} className="mb-6 flex flex-wrap items-center gap-2">
      <Link href={`${path}?dzien=${shift(day, -1)}`} className="btn-secondary h-12 px-4 text-lg" aria-label="Poprzedni dzień">
        ←
      </Link>
      <input type="date" name="dzien" defaultValue={day} className="input h-12 w-auto" aria-label="Dzień" />
      <button type="submit" className="btn-secondary h-12">
        Pokaż
      </button>
      <Link href={`${path}?dzien=${shift(day, 1)}`} className="btn-secondary h-12 px-4 text-lg" aria-label="Następny dzień">
        →
      </Link>
      <span className="w-full font-medium sm:ml-2 sm:w-auto">{formatDate(dayDate(day))}</span>
    </form>
  );
}

export const kgInput = "input h-14 w-full text-right text-2xl sm:w-36";
/** Kafelek: duża karta wygodna do dotknięcia na telefonie. */
export const tile = "card flex flex-col gap-3 p-4";
export const tileBtn = "btn-primary h-14 w-full text-lg sm:w-auto";
