import Link from "next/link";

import { requireLaundrySanokUser } from "@/lib/auth";

// Aplikacja „Pralnia Sanok”. Na razie tylko wejście z uprawnieniem; zawartość
// powstanie, gdy będzie wiadomo, co ma robić.
export const dynamic = "force-dynamic";

export const metadata = { title: "Pralnia Sanok" };

export default async function PralniaSanokPage() {
  const user = await requireLaundrySanokUser();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10">
      <div className="card flex flex-col gap-4 p-8">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-xl bg-[#7c3aed] text-xl font-semibold text-white"
        >
          S
        </span>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Pralnia Sanok</h1>
          <p className="mt-2 text-muted">Aplikacja jest w przygotowaniu. Zalogowano jako {user.name}.</p>
        </div>
        <Link href="/" className="text-accent hover:underline">
          ← Wybór aplikacji
        </Link>
      </div>
    </main>
  );
}
