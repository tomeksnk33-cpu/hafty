"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { removeFiles, saveFile } from "@/lib/storage";
import { streetCan } from "@/lib/street/access";
import { ITEM_SELECT } from "@/lib/street/data";
import { mailOrder } from "@/lib/street/order-mail";
import { buildOrderPdf } from "@/lib/street/order-pdf";
import {
  collectionNames,
  EMAIL_PROBLEM,
  logoSizeFor,
  notesField,
  parseEmails,
  productionNumber,
  streetOrderSchema,
  type StreetOrderInput,
} from "@/lib/street/orders";
import { STREET_FOLDER } from "@/lib/street/schema";

const LIST = "/street-autonomy/zlecenia";

/** Zapisuje zlecenie z PDF i wysyła je mailem. Błąd poczty nie kasuje zlecenia — można wysłać ponownie. */
export async function createOrder(input: StreetOrderInput): Promise<{ error: string } | { id: string }> {
  const user = await requireStreetAutonomyUser("zlecanie");

  const parsed = streetOrderSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { notes, items } = parsed.data;
  const emails = parseEmails(parsed.data.email);
  if (!emails) return { error: EMAIL_PROBLEM };

  const found = await prisma.streetCollectionItem.findMany({
    where: { id: { in: items.map((row) => row.itemId) } },
    select: { ...ITEM_SELECT, collection: { select: { name: true } } },
  });

  const rows = [];
  for (const { itemId, sizes } of items) {
    const item = found.find((entry) => entry.id === itemId);
    if (!item) return { error: "Któregoś z wybranych modeli nie ma już w kolekcji. Odśwież stronę." };

    const missing = sizes.find(({ size }) => item.placements.some((placement) => !logoSizeFor(placement, size)));
    if (missing) {
      return { error: `${item.model.name}: w kolekcji brakuje wymiaru logo dla rozmiaru ${missing.size}.` };
    }
    rows.push({ item, collectionName: item.collection.name, sizes });
  }

  const order = await prisma.streetOrder.create({
    data: {
      collectionName: collectionNames(rows).join(", "),
      notes: notes || null,
      email: emails.join(", "),
      createdBy: user.name,
      lines: {
        create: rows
          .flatMap(({ item, collectionName, sizes }, index) =>
            sizes.map((size) => ({ item: index, collectionName, modelName: item.model.name, ...size })),
          )
          .map((line, position) => ({ ...line, position })),
      },
    },
  });

  try {
    const pdf = await buildOrderPdf({ ...order, items: rows });
    const stored = await saveFile(
      `${STREET_FOLDER}/zlecenia`,
      new File([new Uint8Array(pdf)], `zlecenie-${productionNumber(order.number)}.pdf`, { type: "application/pdf" }),
    );
    await prisma.streetOrder.update({
      where: { id: order.id },
      data: { pdfUrl: stored.url, pdfPathname: stored.pathname },
    });
  } catch (error) {
    console.error("Nie przygotowano PDF zlecenia produkcyjnego:", error);
    await prisma.streetOrder.delete({ where: { id: order.id } });

    return { error: "Nie udało się przygotować pliku PDF. Zlecenie nie zostało zapisane ani wysłane. Spróbuj ponownie." };
  }

  await mailOrder(order.id, emails.join(", "));
  revalidatePath(LIST, "layout");

  return { id: order.id };
}

export type SendState = { error: string } | { sentTo: string } | null;

export async function sendOrder(id: string, _previous: SendState, formData: FormData): Promise<SendState> {
  const user = await requireStreetAutonomyUser("zlecanie");

  // Pracownik może dokończyć nieudaną wysyłkę, ale nie wysyła zlecenia ponownie.
  if (!streetCan(user, "zarzadzanie")) {
    const order = await prisma.streetOrder.findUnique({ where: { id }, select: { sentAt: true } });
    if (order?.sentAt) return { error: "To zlecenie jest już wysłane. Ponownie może je wysłać właściciel." };
  }

  const emails = parseEmails(String(formData.get("email") ?? ""));
  if (!emails) return { error: EMAIL_PROBLEM };

  const problem = await mailOrder(id, emails.join(", "));
  revalidatePath(LIST, "layout");

  return problem ? { error: problem } : { sentTo: emails.join(", ") };
}

/** Oznacza jeden rozmiar zlecenia jako zrealizowany albo cofa oznaczenie. */
export async function setLineDone(lineId: string, done: boolean) {
  const user = await requireStreetAutonomyUser("realizacja");

  // Warunek na `doneAt` zostawia pierwszy wpis, gdy dwie osoby klikną to samo.
  await prisma.streetOrderLine.updateMany({
    where: { id: lineId, doneAt: done ? null : { not: null } },
    data: done ? { doneAt: new Date(), doneBy: user.name } : { doneAt: null, doneBy: null },
  });
  revalidatePath(LIST, "layout");
}

export type NotesState = { text: string; error?: string } | null;

export async function saveWorkNotes(id: string, _previous: NotesState, formData: FormData): Promise<NotesState> {
  const user = await requireStreetAutonomyUser("realizacja");

  const text = String(formData.get("workNotes") ?? "").replace(/\r\n/g, "\n");
  const parsed = notesField.safeParse(text);
  if (!parsed.success) return { text, error: parsed.error.issues[0].message };

  const { count } = await prisma.streetOrder.updateMany({
    where: { id },
    data: parsed.data
      ? { workNotes: parsed.data, workNotesBy: user.name, workNotesAt: new Date() }
      : { workNotes: null, workNotesBy: null, workNotesAt: null },
  });
  if (count === 0) return { text, error: "Tego zlecenia już nie ma." };
  revalidatePath(LIST, "layout");

  return { text: parsed.data };
}

export async function deleteOrder(id: string) {
  await requireStreetAutonomyUser("zarzadzanie");

  const order = await prisma.streetOrder.findUnique({ where: { id }, select: { pdfUrl: true, pdfPathname: true } });
  await prisma.streetOrder.deleteMany({ where: { id } });
  if (order?.pdfUrl && order.pdfPathname) await removeFiles([{ url: order.pdfUrl, pathname: order.pdfPathname }]);

  revalidatePath(LIST, "layout");
  redirect(LIST);
}
