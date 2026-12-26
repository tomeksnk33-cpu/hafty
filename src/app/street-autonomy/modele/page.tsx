import { PageHeader } from "@/components/page-header";
import { AssetLibrary } from "@/components/street/asset-library";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function ModelsPage() {
  await requireStreetAutonomyUser();

  const rows = await prisma.streetModel.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      url: true,
      width: true,
      height: true,
      _count: { select: { items: true } },
    },
  });

  return (
    <>
      <PageHeader title="Modele" subtitle="Zdjęcia asortymentu, na których umieszczasz logo." />
      <AssetLibrary
        kind="model"
        assets={rows.map(({ _count, ...asset }) => ({ ...asset, used: _count.items }))}
      />
    </>
  );
}
