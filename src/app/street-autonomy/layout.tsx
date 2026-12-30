import Link from "next/link";

import { NavLinks } from "@/components/nav-links";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { streetCan } from "@/lib/street/access";

import { logOut } from "../login/actions";

export const metadata = { title: "STREET AUTONOMY" };

const orders = { href: "/street-autonomy/zlecenia", label: "Zlecenia produkcyjne" };
const full = [
  { href: "/street-autonomy/kolekcje", label: "Kolekcje" },
  orders,
  { href: "/street-autonomy/modele", label: "Modele" },
  { href: "/street-autonomy/logo", label: "Logo" },
];

export default async function StreetAutonomyLayout({ children }: { children: React.ReactNode }) {
  // Uprawnienie sprawdza też każda strona i akcja (layout nie renderuje się przy nawigacji).
  const user = await requireStreetAutonomyUser();

  return (
    <>
      <header className="border-b border-line bg-surface print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
          <div className="flex items-baseline gap-3">
            <Link href="/street-autonomy" className="text-lg font-semibold tracking-tight">
              STREET AUTONOMY
            </Link>
            {user.streetRole ? null : (
              <Link href="/" title="Wybór aplikacji" className="hidden text-sm text-muted hover:text-ink sm:inline">
                Zmień aplikację
              </Link>
            )}
          </div>
          <div className="order-3 w-full sm:order-none sm:w-auto">
            <NavLinks items={streetCan(user, "kolekcje") ? full : [orders]} />
          </div>
          <div className="ml-auto flex items-center gap-4">
            <Link href="/konto" title="Moje konto i zmiana hasła" className="max-w-40 truncate text-sm text-muted hover:text-ink">
              {user.name}
            </Link>
            <form action={logOut}>
              <button type="submit" className="text-sm text-muted hover:text-ink">
                Wyloguj
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8 print:max-w-none print:p-0">{children}</main>
    </>
  );
}
