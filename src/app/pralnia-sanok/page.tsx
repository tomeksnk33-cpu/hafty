import Link from "next/link";

import { requireLaundrySanokUser } from "@/lib/auth";

import { sanokNav } from "./nav";

export const dynamic = "force-dynamic";

// Menu z kafelkami — wygodne na telefonie; na komputerze te same zakładki są też w pasku u góry.
export default async function PralniaSanokMenu() {
  const user = await requireLaundrySanokUser();

  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Pralnia Sanok</h1>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {sanokNav(user).map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="card flex min-h-32 flex-col items-center justify-center gap-1 p-4 text-center transition-colors hover:border-accent/40 active:bg-accent-soft"
          >
            <span aria-hidden className="text-4xl">
              {n.icon}
            </span>
            <span className="text-lg font-semibold">{n.label}</span>
            <span className="text-xs text-muted">{n.hint}</span>
          </Link>
        ))}
      </div>
      <p className="mt-6 text-center text-sm text-muted">
        Zalogowano jako {user.name} ·{" "}
        <Link href="/" className="text-accent hover:underline">
          Zmień aplikację
        </Link>
      </p>
    </div>
  );
}
