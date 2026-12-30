"use client";

import { useRouter } from "next/navigation";

import { deleteAsset, renameAsset } from "@/app/street-autonomy/actions";
import { ConfirmAction } from "@/components/confirm-action";
import { EmptyState } from "@/components/page-header";
import type { StreetAsset } from "@/lib/street/geometry";

import { AssetImage } from "./asset-image";
import { AssetUpload } from "./asset-upload";
import { Rename } from "./rename";

export function AssetLibrary({
  kind,
  assets,
  canDelete,
}: {
  kind: "model" | "logo";
  assets: (StreetAsset & { used: number })[];
  canDelete: boolean;
}) {
  const router = useRouter();

  return (
    <div className="space-y-6">
      <AssetUpload kind={kind} onAdded={() => router.refresh()} />

      {assets.length === 0 ? (
        <EmptyState
          title={kind === "model" ? "Nie ma jeszcze żadnego modelu" : "Nie ma jeszcze żadnego logo"}
          hint="Wpisz nazwę, wybierz obrazek i kliknij „Dodaj”."
        />
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {assets.map((asset) => (
            <li key={asset.id} className="card flex flex-col overflow-hidden">
              <AssetImage kind={kind} asset={asset} />
              <div className="flex flex-1 flex-col justify-between gap-2 border-t border-line p-3">
                <Rename name={asset.name} save={renameAsset.bind(null, kind, asset.id)} className="font-medium" />
                {asset.used > 0 ? (
                  <p className="text-xs text-muted">Użyte w kolekcjach: {asset.used}×</p>
                ) : !canDelete ? null : (
                  <ConfirmAction
                    action={deleteAsset.bind(null, kind, asset.id)}
                    label="Usuń"
                    title={`Usunąć „${asset.name}”?`}
                    confirmLabel="Usuń"
                    danger
                    buttonClassName="self-start text-xs text-accent hover:underline"
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
