import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { StreetWizard } from "@/components/street/wizard";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { ITEM_SELECT, streetAssets } from "@/lib/street/data";

export const dynamic = "force-dynamic";

export default async function EditItemPage(
  props: PageProps<"/street-autonomy/kolekcje/[id]/pozycje/[itemId]">,
) {
  await requireStreetAutonomyUser("kolekcje");
  const { id, itemId } = await props.params;

  const [item, assets] = await Promise.all([
    prisma.streetCollectionItem.findFirst({
      where: { id: itemId, collectionId: id },
      select: { ...ITEM_SELECT, collection: { select: { id: true, name: true } } },
    }),
    streetAssets(),
  ]);

  if (!item) notFound();

  const { collection, ...rest } = item;

  return (
    <>
      <PageHeader title={collection.name} subtitle={`Edycja: ${item.model.name}`} />
      <StreetWizard {...assets} collection={collection} item={rest} />
    </>
  );
}
