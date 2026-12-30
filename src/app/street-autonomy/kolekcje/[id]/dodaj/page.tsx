import { notFound } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { StreetWizard } from "@/components/street/wizard";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { streetAssets } from "@/lib/street/data";

export const dynamic = "force-dynamic";

export default async function AddItemPage(props: PageProps<"/street-autonomy/kolekcje/[id]/dodaj">) {
  await requireStreetAutonomyUser("kolekcje");
  const { id } = await props.params;
  const { po } = await props.searchParams;

  const [collection, assets] = await Promise.all([
    prisma.streetCollection.findUnique({ where: { id }, select: { id: true, name: true } }),
    streetAssets(),
  ]);

  if (!collection) notFound();

  return (
    <>
      <PageHeader title={collection.name} subtitle={po ? "Zapisano. Wybierz następny model." : "Dodaj model do kolekcji."} />
      <StreetWizard key={String(po ?? "")} {...assets} collection={collection} />
    </>
  );
}
