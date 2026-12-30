import Link from "next/link";
import { notFound } from "next/navigation";

import { PrintButton } from "@/app/pralnia-sanok/raport/print-button";
import { ConfirmAction } from "@/components/confirm-action";
import { EmptyState } from "@/components/page-header";
import { ItemCard } from "@/components/street/item-card";
import { Rename } from "@/components/street/rename";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { streetCan } from "@/lib/street/access";
import { ITEM_SELECT } from "@/lib/street/data";

import { deleteCollection, deleteItem, renameCollection } from "../../actions";

export const dynamic = "force-dynamic";

export default async function CollectionPage(props: PageProps<"/street-autonomy/kolekcje/[id]">) {
  const user = await requireStreetAutonomyUser("kolekcje");
  const canDelete = streetCan(user, "zarzadzanie");
  const { id } = await props.params;

  const collection = await prisma.streetCollection.findUnique({
    where: { id },
    select: { name: true, items: { orderBy: { createdAt: "asc" }, select: ITEM_SELECT } },
  });

  if (!collection) notFound();

  const base = `/street-autonomy/kolekcje/${id}`;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1 className="min-w-0 text-2xl font-semibold tracking-tight">
          <Rename name={collection.name} save={renameCollection.bind(null, id)} />
        </h1>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Link href={`${base}/dodaj`} className="btn-secondary">
            + Dodaj model
          </Link>
          {collection.items.length > 0 ? (
            <>
              <PrintButton label="🖨 Drukuj" />
              {streetCan(user, "zlecanie") ? (
                <Link href={`/street-autonomy/zlecenia/nowe?kolekcja=${id}`} className="btn-primary">
                  Zleć produkcję
                </Link>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {collection.items.length === 0 ? (
        <EmptyState title="Ta kolekcja jest pusta" hint="Dodaj pierwszy model." />
      ) : (
        <div className="space-y-6 print:space-y-0">
          {collection.items.map((item) => (
            <div key={item.id} className="print:break-after-page print:last:break-after-auto">
              <ItemCard
                item={item}
                actions={
                  <div className="flex gap-2 print:hidden">
                    <Link href={`${base}/pozycje/${item.id}`} className="btn-secondary">
                      Edytuj
                    </Link>
                    {canDelete ? (
                      <ConfirmAction
                        action={deleteItem.bind(null, item.id)}
                        label="Usuń"
                        title={`Usunąć „${item.model.name}” z kolekcji?`}
                        text="Znikną też umiejscowienie i wymiary logo na tym modelu."
                        confirmLabel="Usuń"
                        danger
                        buttonClassName="btn-danger"
                      />
                    ) : null}
                  </div>
                }
              />
            </div>
          ))}
        </div>
      )}

      {canDelete ? (
        <div className="mt-8 print:hidden">
          <ConfirmAction
            action={deleteCollection.bind(null, id)}
            label="Usuń całą kolekcję"
            title={`Usunąć kolekcję „${collection.name}”?`}
            text="Znikną wszystkie jej modele i wymiary. Zdjęcia modeli i logo zostaną."
            confirmLabel="Usuń"
            danger
            buttonClassName="btn-danger"
          />
        </div>
      ) : null}
    </>
  );
}
