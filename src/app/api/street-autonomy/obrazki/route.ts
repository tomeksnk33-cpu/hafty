import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { removeFiles, saveFile } from "@/lib/storage";
import { streetCan } from "@/lib/street/access";
import { nameField, STREET_FOLDER } from "@/lib/street/schema";
import { PHOTO_MAX_BYTES } from "@/lib/uploads";
import { fieldValue } from "@/lib/validation";

const schema = z.object({
  kind: z.enum(["model", "logo"]),
  name: nameField("Podaj nazwę"),
  width: z.coerce.number().int().min(1).max(5000),
  height: z.coerce.number().int().min(1).max(5000),
});

/**
 * Dodaje model albo logo: obrazek i rekord jednym żądaniem, żeby nie zostawały
 * pliki bez wpisu. Trasa zamiast akcji serwerowej, bo akcje mają limit 1 MB.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();

  if (!user) return NextResponse.json({ error: "Zaloguj się ponownie." }, { status: 401 });
  if (!streetCan(user, "kolekcje")) {
    return NextResponse.json({ error: "Nie masz uprawnień do dodawania modeli i logo." }, { status: 403 });
  }

  const formData = await request.formData();
  const parsed = schema.safeParse({
    kind: fieldValue(formData, "kind"),
    name: fieldValue(formData, "name"),
    width: fieldValue(formData, "width"),
    height: fieldValue(formData, "height"),
  });
  const file = formData.get("file");

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }

  if (!(file instanceof File) || !["image/png", "image/jpeg"].includes(file.type)) {
    return NextResponse.json({ error: "Wybierz obrazek PNG albo JPG." }, { status: 400 });
  }

  if (file.size > PHOTO_MAX_BYTES) {
    return NextResponse.json({ error: "Obrazek jest za duży (limit 4 MB)." }, { status: 400 });
  }

  const { kind, name, width, height } = parsed.data;

  try {
    const stored = await saveFile(`${STREET_FOLDER}/${kind}`, file);
    const data = { name, width, height, url: stored.url, pathname: stored.pathname };
    const select = { id: true, name: true, url: true, width: true, height: true };

    try {
      const asset =
        kind === "model"
          ? await prisma.streetModel.create({ data, select })
          : await prisma.streetLogo.create({ data, select });

      return NextResponse.json(asset);
    } catch (error) {
      await removeFiles([stored]);
      throw error;
    }
  } catch (error) {
    console.error("Nie zapisano obrazka STREET AUTONOMY:", error);

    return NextResponse.json({ error: "Nie udało się zapisać obrazka. Spróbuj ponownie." }, { status: 500 });
  }
}
