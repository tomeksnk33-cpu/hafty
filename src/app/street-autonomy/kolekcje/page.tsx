import Link from "next/link";

import { EmptyState, PageHeader } from "@/components/page-header";
import { PlacementGraphics } from "@/components/street/placement-graphics";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ITEM_SELECT } from "@/lib/street/data";

export const dynamic = "force-dynamic";

export default async function CollectionsPage() {
  await requireStreetAutonomyUser("kolekcje");

  const collections = await prisma.streetCollection.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      _count: { select: { items: true } },
      items: { orderBy: { createdAt: "asc" }, take: 1, select: ITEM_SELECT },
    },
  });

  const add = (
    <Link href="/street-autonomy/kolekcje/nowa" className="btn-primary">
      + Nowa kolekcja
    </Link>
  );

  return (
    <>
      <PageHeader title="Kolekcje" subtitle="Ubrania z logo i wymiarami dla wykonawcy." action={add} />

      {collections.length === 0 ? (
        <EmptyState
          title="Nie ma jeszcze żadnej kolekcji"
          hint="Kreator poprowadzi Cię przez nazwę, model, logo, umiejscowienie i odległości."
        />
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {collections.map(({ id, name, items: [first], _count }) => (
            <li key={id}>
              <Link href={`/street-autonomy/kolekcje/${id}`} className="card block overflow-hidden hover:border-accent">
                <span className="flex aspect-square items-center justify-center bg-white p-2">
                  {first ? (
                    <svg viewBox={`0 0 ${first.model.width} ${first.model.height}`} className="size-full" aria-hidden>
                      <PlacementGraphics
                        model={first.model}
                        placements={first.placements.map((placement) => ({ ...placement, distances: [] }))}
                      />
                    </svg>
                  ) : null}
                </span>
                <span className="block border-t border-line p-3">
                  <span className="block font-medium break-words">{name}</span>
                  <span className="text-sm text-muted">Modele: {_count.items}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
