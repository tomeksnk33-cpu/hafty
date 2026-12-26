import Link from "next/link";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth";

import { logOut } from "./login/actions";

// Ekran startowy: wybór, z której aplikacji korzystamy. Obie działają na tej
// samej bazie i tych samych kontach pracowników.
export const dynamic = "force-dynamic";

const apps = [
  {
    href: "/pulpit",
    title: "Baza haftów",
    description: "Realizacje ze zdjęciami, klienci, katalog nici i dziennik pracy.",
    mark: "H",
    markClass: "bg-accent text-white",
  },
  {
    href: "/pralnia",
    title: "Trasa pralni",
    description: "Głosowe zapisywanie trasy u klientów i mail z podsumowaniem.",
    mark: "P",
    markClass: "bg-[#1f5fa8] text-white",
  },
  {
    href: "/rejestrator",
    title: "Rejestrator czasu pracy",
    description: "Wejścia i wyjścia z rozpoznawaniem twarzy, prace, normy i raport dnia.",
    mark: "R",
    markClass: "bg-[#15803d] text-white",
  },
  {
    href: "/obecnosc",
    title: "Lista Obecności Brzozów",
    description: "Głosowe rozpoczęcie i zakończenie pracy, mail z godziną i grafik godzin.",
    mark: "O",
    markClass: "bg-[#b45309] text-white",
  },
  {
    href: "/pralnia-sanok",
    title: "Pralnia Sanok",
    description: "Aplikacja pralni w Sanoku.",
    mark: "S",
    markClass: "bg-[#7c3aed] text-white",
  },
  {
    href: "/street-autonomy",
    title: "STREET AUTONOMY",
    description: "Kolekcje ubrań z logo: umiejscowienie, rozmiary i odległości.",
    mark: "SA",
    markClass: "bg-[#0f766e] text-white",
  },
] as const;

export default async function AppChooserPage() {
  const user = await requireUser();

  // Klient haftów ma tylko swoje zlecenia.
  if (user.clientId) redirect("/moje-zlecenia");

  const access: Record<(typeof apps)[number]["href"], boolean> = {
    "/pulpit": user.canUseEmbroidery,
    "/pralnia": user.canUseLaundry,
    "/rejestrator": user.canUseTimeclock,
    "/obecnosc": user.canUseAttendance,
    "/pralnia-sanok": user.canUseLaundrySanok,
    "/street-autonomy": user.canUseStreetAutonomy,
  };
  const allowed = apps.filter((app) => access[app.href]);

  // Z dostępem do jednej aplikacji nie ma czego wybierać — od razu do niej.
  if (allowed.length === 1) redirect(allowed[0].href);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- statyczny plik z public/, bez optymalizacji */}
          <img src="/brand/logo.png" alt="GTM Bukowski" className="mb-6 h-12 w-auto max-w-full" />
          <h1 className="text-2xl font-semibold tracking-tight">Wybierz aplikację</h1>
          <p className="mt-1 text-sm text-muted">Zalogowano jako {user.name}.</p>
        </div>

        <form action={logOut}>
          <button type="submit" className="text-sm text-muted hover:text-ink">
            Wyloguj
          </button>
        </form>
      </div>

      {allowed.length === 0 ? (
        <p role="alert" className="card px-5 py-4 text-sm">
          Twoje konto nie ma dostępu do żadnej aplikacji. Poproś administratora o nadanie uprawnień.
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {allowed.map((app) => (
          // Zwykły <a>, nie <Link>: trasa pralni to osobna, statyczna strona.
          <a
            key={app.href}
            href={app.href}
            className="card group flex flex-col gap-4 p-6 transition-colors hover:border-accent/40"
          >
            <span
              aria-hidden
              className={`flex size-12 items-center justify-center rounded-xl text-xl font-semibold ${app.markClass}`}
            >
              {app.mark}
            </span>
            <span>
              <span className="block text-lg font-semibold group-hover:text-accent">{app.title}</span>
              <span className="mt-1 block text-sm text-muted">{app.description}</span>
            </span>
          </a>
        ))}
      </div>

      <p className="mt-6 text-center text-sm text-muted">
        Wszystkie aplikacje korzystają z jednej bazy i tych samych kont.{" "}
        <Link href="/konto" className="text-accent hover:underline">
          Moje konto
        </Link>
        {user.isAdmin ? (
          <>
            {" · "}
            <Link href="/poczta" className="text-accent hover:underline">
              Sprawdź pocztę
            </Link>
          </>
        ) : null}
      </p>
    </main>
  );
}
