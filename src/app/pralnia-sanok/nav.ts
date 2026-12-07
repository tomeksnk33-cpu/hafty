import type { SessionUser } from "@/lib/auth";

export type SanokNavItem = { href: string; label: string; icon: string; hint: string };

/** Zakładki Pralni Sanok: pasek u góry na komputerze, kafelki menu na telefonie. */
export function sanokNav(user: SessionUser): SanokNavItem[] {
  const items: SanokNavItem[] = [
    { href: "/pralnia-sanok/przyjecie", label: "Przyjęcie prania", icon: "🧺", hint: "kg od klienta" },
    { href: "/pralnia-sanok/pralki", label: "Pralki", icon: "🌀", hint: "wsady i programy" },
    { href: "/pralnia-sanok/chemia", label: "Chemia", icon: "🧴", hint: "wymiany środków" },
    { href: "/pralnia-sanok/liczniki", label: "Liczniki", icon: "📟", hint: "gaz, woda, prąd" },
    { href: "/pralnia-sanok/raport", label: "Raport miesiąca", icon: "📄", hint: "wydruk" },
  ];
  if (user.isAdmin) items.push({ href: "/pralnia-sanok/ustawienia", label: "Ustawienia", icon: "⚙️", hint: "listy i ceny" });
  return items;
}
