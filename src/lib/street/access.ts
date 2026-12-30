import type { StreetRole } from "@/generated/prisma/enums";

/**
 * Co wolno w STREET AUTONOMY. Listę zleceń i PDF widzi każdy z dostępem do aplikacji.
 *
 * - `kolekcje`: tworzenie i zmiana kolekcji, modeli i logo,
 * - `zlecanie`: tworzenie zleceń produkcyjnych,
 * - `realizacja`: oznaczanie rozmiarów jako zrealizowane i uwagi z realizacji,
 * - `zarzadzanie`: usuwanie (kolekcji, modeli, logo, zleceń) i ponowna wysyłka zleceń.
 */
export type StreetPermission = "kolekcje" | "zlecanie" | "realizacja" | "zarzadzanie";

const PERMISSIONS: Record<StreetRole, StreetPermission[]> = {
  OWNER: ["kolekcje", "zlecanie", "realizacja", "zarzadzanie"],
  WORKER: ["zlecanie", "realizacja"],
  CONTRACTOR: ["kolekcje"],
};

export const STREET_ROLES: Record<StreetRole, { label: string; hint: string }> = {
  OWNER: { label: "Właściciel SA", hint: "Loguje się tylko do STREET AUTONOMY i może tam robić wszystko." },
  WORKER: {
    label: "Pracownik SA",
    hint: "Loguje się tylko do STREET AUTONOMY. Tworzy zlecenia produkcyjne, oznacza rozmiary jako zrealizowane i wpisuje uwagi. Nie widzi kolekcji.",
  },
  CONTRACTOR: {
    label: "Wykonawca SA",
    hint: "Loguje się tylko do STREET AUTONOMY. Tworzy i zmienia kolekcje, modele i logo, ale ich nie usuwa. Zlecenia tylko ogląda.",
  },
};

/** Konto bez roli SA, ale z dostępem do aplikacji (np. administrator), może wszystko. */
export function streetCan(
  user: { canUseStreetAutonomy: boolean; streetRole: StreetRole | null },
  permission: StreetPermission,
) {
  return user.canUseStreetAutonomy && PERMISSIONS[user.streetRole ?? "OWNER"].includes(permission);
}
