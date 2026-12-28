import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

const ASSET = { id: true, name: true, url: true, pathname: true, width: true, height: true } as const;

/** Model ubrania w kolekcji ze wszystkim, co trzeba narysować i opisać. */
export const ITEM_SELECT = {
  id: true,
  model: { select: ASSET },
  placements: {
    orderBy: { position: "asc" },
    select: {
      id: true,
      x: true,
      y: true,
      widthPct: true,
      rotation: true,
      notes: true,
      logo: { select: ASSET },
      sizes: { orderBy: { position: "asc" }, select: { size: true, widthCm: true, heightCm: true } },
      distances: {
        orderBy: { position: "asc" },
        select: { x: true, y: true, logoX: true, logoY: true, cm: true, label: true },
      },
    },
  },
} satisfies Prisma.StreetCollectionItemSelect;

export type StreetItem = Prisma.StreetCollectionItemGetPayload<{ select: typeof ITEM_SELECT }>;

export async function streetAssets() {
  const [models, logos] = await Promise.all([
    prisma.streetModel.findMany({ select: ASSET, orderBy: { name: "asc" } }),
    prisma.streetLogo.findMany({ select: ASSET, orderBy: { name: "asc" } }),
  ]);

  return { models, logos };
}
