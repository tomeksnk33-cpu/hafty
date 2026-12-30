import Link from "next/link";

import { EmptyState, PageHeader } from "@/components/page-header";
import { OrderWizard } from "@/components/street/order-wizard";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { streetCan } from "@/lib/street/access";
import { ITEM_SELECT } from "@/lib/street/data";

export const dynamic = "force-dynamic";
// Akcja przygotowuje PDF i czeka na serwer poczty.
export const maxDuration = 60;

export default async function NewOrderPage(props: PageProps<"/street-autonomy/zlecenia/nowe">) {
  const user = await requireStreetAutonomyUser("zlecanie");
  const { kolekcja } = await props.searchParams;

  const [collections, last] = await Promise.all([
    prisma.streetCollection.findMany({
      where: { items: { some: {} } },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, items: { orderBy: { createdAt: "asc" }, select: ITEM_SELECT } },
    }),
    prisma.streetOrder.findFirst({ orderBy: { createdAt: "desc" }, select: { email: true } }),
  ]);

  return (
    <>
      <PageHeader title="Nowe zlecenie produkcyjne" />
      {collections.length === 0 ? (
        <EmptyState
          title="Nie ma jeszcze kolekcji z modelami"
          hint="Zlecenie powstaje z kolekcji, więc najpierw musi powstać kolekcja."
          action={
            streetCan(user, "kolekcje") ? (
              <Link href="/street-autonomy/kolekcje/nowa" className="btn-primary">
                + Nowa kolekcja
              </Link>
            ) : null
          }
        />
      ) : (
        <OrderWizard
          collections={collections}
          initialCollection={collections.find((collection) => collection.id === kolekcja)?.id}
          lastEmail={last?.email ?? ""}
        />
      )}
    </>
  );
}
