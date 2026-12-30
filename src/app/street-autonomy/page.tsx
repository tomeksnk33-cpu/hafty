import { redirect } from "next/navigation";

import { requireStreetAutonomyUser } from "@/lib/auth";
import { streetCan } from "@/lib/street/access";

export default async function StreetAutonomyPage() {
  const user = await requireStreetAutonomyUser();

  redirect(streetCan(user, "kolekcje") ? "/street-autonomy/kolekcje" : "/street-autonomy/zlecenia");
}
