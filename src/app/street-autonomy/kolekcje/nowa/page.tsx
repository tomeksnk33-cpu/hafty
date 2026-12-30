import { PageHeader } from "@/components/page-header";
import { StreetWizard } from "@/components/street/wizard";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { streetAssets } from "@/lib/street/data";

export const dynamic = "force-dynamic";

export default async function NewCollectionPage() {
  await requireStreetAutonomyUser("kolekcje");

  return (
    <>
      <PageHeader title="Nowa kolekcja" />
      <StreetWizard {...await streetAssets()} />
    </>
  );
}
