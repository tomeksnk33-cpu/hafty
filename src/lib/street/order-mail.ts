import "server-only";

import { prisma } from "@/lib/db";
import { mailConfigured, mailErrorText, sendMail } from "@/lib/mail";
import { openFile } from "@/lib/storage";

import { collectionNames, formatPieces, groupLines, productionNumber, sumPieces } from "./orders";

const escape = (value: string) =>
  value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Wysyła zapisany PDF zlecenia i zapisuje wynik. Zwraca opis błędu albo null. */
export async function mailOrder(id: string, email: string): Promise<string | null> {
  const order = await prisma.streetOrder.findUnique({
    where: { id },
    include: { lines: { orderBy: { position: "asc" } } },
  });
  if (!order?.pdfPathname) return "Tego zlecenia już nie ma.";

  const number = productionNumber(order.number);
  const total = formatPieces(sumPieces(order.lines));
  const collections = collectionNames(order.lines);
  const many = collections.length > 1;
  const models = groupLines(order.lines).map(({ modelName, collectionName, sizes }) => ({
    modelName: many ? `${modelName} (${collectionName})` : modelName,
    sizes: sizes.map((line) => `${line.size}: ${formatPieces(line.quantity)}`).join(", "),
  }));

  let problem: string | null = null;
  let sent = false;

  if (!mailConfigured()) {
    problem = "Serwer nie ma skonfigurowanej poczty (SMTP).";
  } else {
    try {
      const file = await openFile(order.pdfPathname);
      if (!file) throw new Error("Brak pliku PDF w magazynie.");

      const { rejected } = await sendMail({
        to: email,
        subject: `Zlecenie produkcyjne ${number} — ${many ? `kolekcje: ${collections.length}` : order.collectionName} (${total})`,
        text: [
          `Zlecenie produkcyjne ${number}`,
          `${many ? "Kolekcje" : "Kolekcja"}: ${order.collectionName}`,
          "",
          ...models.map((model) => `${model.modelName} — ${model.sizes}`),
          "",
          `Razem: ${total}`,
          ...(order.notes ? ["", `Uwagi: ${order.notes}`] : []),
          "",
          "Rysunki z umiejscowieniem i wymiarami logo są w załączonym pliku PDF.",
        ].join("\n"),
        html: `<h2>Zlecenie produkcyjne ${number}</h2>
<p>${many ? "Kolekcje" : "Kolekcja"}: <b>${escape(order.collectionName)}</b></p>
<table cellpadding="6">${models
          .map((model) => `<tr><td><b>${escape(model.modelName)}</b></td><td>${escape(model.sizes)}</td></tr>`)
          .join("")}</table>
<p>Razem: <b>${total}</b></p>
${order.notes ? `<p>Uwagi: ${escape(order.notes).replace(/\n/g, "<br>")}</p>` : ""}
<p>Rysunki z umiejscowieniem i wymiarami logo są w załączonym pliku PDF.</p>`,
        attachments: [
          {
            filename: `zlecenie-${number}.pdf`,
            content: Buffer.from(await new Response(file.body).arrayBuffer()),
            contentType: "application/pdf",
          },
        ],
      });
      sent = true;
      if (rejected.length > 0) problem = `Serwer poczty odrzucił adres: ${rejected.join(", ")}. Do pozostałych mail wyszedł.`;
    } catch (error) {
      console.error("Nie wysłano zlecenia produkcyjnego:", error);
      problem = mailErrorText(error, email);
    }
  }

  await prisma.streetOrder.update({
    where: { id },
    // Nieudana ponowna wysyłka nie kasuje informacji o wcześniejszej udanej.
    data: { email, mailError: problem, ...(sent ? { sentAt: new Date() } : {}) },
  });

  return problem;
}
