import Image from "next/image";

import type { StreetAsset } from "@/lib/street/geometry";

/** Miniatura w całości, bez kadrowania. Logo na szarym tle, żeby było widać i białe, i czarne. */
export function AssetImage({ kind, asset }: { kind: "model" | "logo"; asset: StreetAsset }) {
  return (
    <span className={`relative block aspect-square w-full ${kind === "logo" ? "bg-stone-300" : "bg-white"}`}>
      <Image
        src={asset.url}
        alt=""
        fill
        sizes="240px"
        className={`object-contain ${kind === "logo" ? "p-4" : "p-1"}`}
      />
    </span>
  );
}
