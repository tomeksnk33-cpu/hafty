import { PageHeader } from "@/components/page-header";
import { AssetLibrary } from "@/components/street/asset-library";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { streetCan } from "@/lib/street/access";

export const dynamic = "force-dynamic";

export default async function LogosPage() {
  const user = await requireStreetAutonomyUser("kolekcje");

  const rows = await prisma.streetLogo.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      url: true,
      width: true,
      height: true,
      _count: { select: { placements: true } },
    },
  });

  return (
    <>
      <PageHeader title="Logo" subtitle="Logo do umieszczania na modelach." />
      <AssetLibrary
        canDelete={streetCan(user, "zarzadzanie")}
        kind="logo"
        assets={rows.map(({ _count, ...asset }) => ({ ...asset, used: _count.placements }))}
      />
    </>
  );
}
