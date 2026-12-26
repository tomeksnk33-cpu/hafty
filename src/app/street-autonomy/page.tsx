import { redirect } from "next/navigation";

import { requireStreetAutonomyUser } from "@/lib/auth";

export default async function StreetAutonomyPage() {
  await requireStreetAutonomyUser();

  redirect("/street-autonomy/kolekcje");
}
