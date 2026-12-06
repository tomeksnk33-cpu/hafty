import Link from "next/link";

import { NavLinks, type NavItem } from "@/components/nav-links";
import { requireLaundrySanokUser } from "@/lib/auth";

import { logOut } from "../login/actions";

export const metadata = { title: "Pralnia Sanok" };

export default async function PralniaSanokLayout({ children }: { children: React.ReactNode }) {
  // Uprawnienie sprawdza też każda strona i akcja (layout nie renderuje się przy nawigacji).
  const user = await requireLaundrySanokUser();

  const nav: NavItem[] = [
    { href: "/pralnia-sanok/przyjecie", label: "Przyjęcie prania" },
    { href: "/pralnia-sanok/pralki", label: "Pralki" },
    { href: "/pralnia-sanok/chemia", label: "Chemia" },
    { href: "/pralnia-sanok/liczniki", label: "Liczniki" },
    { href: "/pralnia-sanok/raport", label: "Raport miesiąca" },
  ];
  if (user.isAdmin) nav.push({ href: "/pralnia-sanok/ustawienia", label: "Ustawienia" });

  return (
    <>
      <header className="border-b border-line bg-surface print:hidden">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
          <div className="flex items-baseline gap-3">
            <Link href="/pralnia-sanok/przyjecie" className="text-lg font-semibold tracking-tight">
              Pralnia Sanok
            </Link>
            <Link href="/" title="Wybór aplikacji" className="text-sm text-muted hover:text-ink">
              Zmień aplikację
            </Link>
          </div>
          <div className="order-3 w-full sm:order-none sm:w-auto">
            <NavLinks items={nav} />
          </div>
          <div className="ml-auto flex items-center gap-4">
            <span className="max-w-40 truncate text-sm text-muted">{user.name}</span>
            <form action={logOut}>
              <button type="submit" className="text-sm text-muted hover:text-ink">
                Wyloguj
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 print:max-w-none print:p-0">{children}</main>
    </>
  );
}
