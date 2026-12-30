"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { removeFiles } from "@/lib/storage";
import { nameField, streetItemSchema, type StreetItemInput } from "@/lib/street/schema";

const collectionName = nameField("Podaj nazwę kolekcji");

function refresh() {
  revalidatePath("/street-autonomy", "layout");
}

export type SaveItemResult = { error: string } | { collectionId: string; itemId: string };

/** Zapisuje jeden model kolekcji z logo i wymiarami; przy pierwszym zakłada kolekcję. */
export async function saveItem(input: StreetItemInput): Promise<SaveItemResult> {
  await requireStreetAutonomyUser("kolekcje");

  const parsed = streetItemSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { collectionId, itemId, modelId, placements } = parsed.data;
  const logoIds = [...new Set(placements.map((placement) => placement.logoId))];

  const [model, logoCount] = await Promise.all([
    prisma.streetModel.findUnique({ where: { id: modelId }, select: { id: true } }),
    prisma.streetLogo.count({ where: { id: { in: logoIds } } }),
  ]);

  if (!model) return { error: "Tego modelu już nie ma. Wybierz inny." };
  if (logoCount !== logoIds.length) return { error: "Któregoś logo już nie ma. Wybierz inne." };

  const rows = placements.map(({ sizes, distances, ...placement }, position) => ({
    ...placement,
    position,
    sizes: { create: sizes.map((size, index) => ({ ...size, position: index })) },
    distances: { create: distances.map((distance, index) => ({ ...distance, position: index })) },
  }));

  let result: SaveItemResult;

  if (collectionId === null) {
    const name = collectionName.safeParse(parsed.data.collectionName);
    if (!name.success) return { error: name.error.issues[0].message };

    const collection = await prisma.streetCollection.create({
      data: { name: name.data, items: { create: { modelId, placements: { create: rows } } } },
      select: { id: true, items: { select: { id: true } } },
    });
    result = { collectionId: collection.id, itemId: collection.items[0].id };
  } else {
    const collection = await prisma.streetCollection.findUnique({
      where: { id: collectionId },
      select: { items: { where: { id: itemId ?? "" }, select: { id: true } } },
    });
    if (!collection || (itemId !== null && collection.items.length === 0)) {
      return { error: "Tej kolekcji albo modelu już nie ma." };
    }

    // Edycja zapisuje logo od nowa — zagnieżdżone operacje Prismy idą w jednej transakcji.
    const item =
      itemId === null
        ? await prisma.streetCollectionItem.create({
            data: { collectionId, modelId, placements: { create: rows } },
            select: { id: true },
          })
        : await prisma.streetCollectionItem.update({
            where: { id: itemId },
            data: { modelId, placements: { deleteMany: {}, create: rows } },
            select: { id: true },
          });
    result = { collectionId, itemId: item.id };
  }

  refresh();
  return result;
}

export async function renameCollection(id: string, name: string) {
  await requireStreetAutonomyUser("kolekcje");

  const parsed = collectionName.safeParse(name);
  if (!parsed.success) return parsed.error.issues[0].message;

  await prisma.streetCollection.updateMany({ where: { id }, data: { name: parsed.data } });
  refresh();
  return null;
}

export async function deleteCollection(id: string) {
  await requireStreetAutonomyUser("zarzadzanie");
  await prisma.streetCollection.deleteMany({ where: { id } });
  refresh();
  redirect("/street-autonomy/kolekcje");
}

export async function deleteItem(id: string) {
  await requireStreetAutonomyUser("zarzadzanie");
  await prisma.streetCollectionItem.deleteMany({ where: { id } });
  refresh();
}

export async function renameAsset(kind: "model" | "logo", id: string, name: string) {
  await requireStreetAutonomyUser("kolekcje");

  const parsed = nameField("Podaj nazwę").safeParse(name);
  if (!parsed.success) return parsed.error.issues[0].message;

  const args = { where: { id }, data: { name: parsed.data } };
  if (kind === "model") await prisma.streetModel.updateMany(args);
  else await prisma.streetLogo.updateMany(args);

  refresh();
  return null;
}

/** Usuwa model albo logo, o ile nie używa go żadna kolekcja (pilnuje tego też klucz obcy w bazie). */
export async function deleteAsset(kind: "model" | "logo", id: string) {
  await requireStreetAutonomyUser("zarzadzanie");

  const args = { where: { id }, select: { url: true, pathname: true } };

  try {
    const file =
      kind === "model" ? await prisma.streetModel.delete(args) : await prisma.streetLogo.delete(args);
    await removeFiles([file]);
  } catch (error) {
    console.error("Nie usunięto obrazka STREET AUTONOMY:", error);
  }

  refresh();
}
