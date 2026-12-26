import Link from "next/link";

import { requireStreetAutonomyUser } from "@/lib/auth";

import { logOut } from "../login/actions";

// Aplikacja „STREET AUTONOMY”. Na razie tylko wejście z uprawnieniem; zawartość
// powstanie, gdy będzie wiadomo, co ma robić.
export const dynamic = "force-dynamic";

export const metadata = { title: "STREET AUTONOMY" };

export default async function StreetAutonomyPage() {
  const user = await requireStreetAutonomyUser();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10">
      <div className="card flex flex-col gap-4 p-8">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-xl bg-[#0f766e] text-xl font-semibold text-white"
        >
          SA
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">STREET AUTONOMY</h1>
          <p className="mt-2 text-muted">Aplikacja jest w przygotowaniu. Zalogowano jako {user.name}.</p>
        </div>
        <div className="flex items-center justify-between gap-4">
          <Link href="/" className="text-accent hover:underline">
            ← Wybór aplikacji
          </Link>
          {/* Konto z dostępem tylko do tej aplikacji wraca z „/” od razu tutaj, więc musi mieć stąd wyjście. */}
          <form action={logOut}>
            <button type="submit" className="text-sm text-muted hover:text-ink">
              Wyloguj
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
