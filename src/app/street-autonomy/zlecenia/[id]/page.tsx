import Link from "next/link";
import { notFound } from "next/navigation";

import { ConfirmAction } from "@/components/confirm-action";
import { LineDone } from "@/components/street/line-done";
import { SendOrderForm } from "@/components/street/send-order-form";
import { WorkNotesForm } from "@/components/street/work-notes-form";
import { requireStreetAutonomyUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { streetCan } from "@/lib/street/access";
import { collectionNames, formatPieces, groupLines, orderProgress, productionNumber, sumPieces } from "@/lib/street/orders";

import { deleteOrder, saveWorkNotes, sendOrder, setLineDone } from "../actions";

export const dynamic = "force-dynamic";
// Akcja czeka na serwer poczty.
export const maxDuration = 60;

const when = (date: Date) =>
  date.toLocaleString("pl-PL", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Warsaw" });

export default async function OrderPage(props: PageProps<"/street-autonomy/zlecenia/[id]">) {
  const user = await requireStreetAutonomyUser();
  const { id } = await props.params;

  const order = await prisma.streetOrder.findUnique({
    where: { id },
    include: { lines: { orderBy: { position: "asc" } } },
  });
  if (!order) notFound();

  const number = productionNumber(order.number);
  const canManage = streetCan(user, "zarzadzanie");
  const canWork = streetCan(user, "realizacja");
  const canSend = canManage || (streetCan(user, "zlecanie") && !order.sentAt);
  const many = collectionNames(order.lines).length > 1;

  return (
    <>
      <Link href="/street-autonomy/zlecenia" className="text-sm text-muted hover:text-ink">
        ← Zlecenia produkcyjne
      </Link>
      <div className="mt-2 mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Zlecenie {number}</h1>
          <p className="mt-1 text-sm break-words text-muted">
            {many ? "Kolekcje" : "Kolekcja"}: {order.collectionName} · {when(order.createdAt)} · {order.createdBy}
          </p>
          <p className="mt-1 text-sm font-medium">{orderProgress(order.lines).label}</p>
        </div>
        {order.pdfUrl ? (
          <a href={order.pdfUrl} download={`zlecenie-${number}.pdf`} className="btn-primary">
            Pobierz PDF
          </a>
        ) : null}
      </div>

      <div className="grid items-start gap-6 md:grid-cols-[3fr_2fr]">
        <section className="card p-5">
          {groupLines(order.lines).map((group, index) => (
            <div key={index} className="mb-5">
              <h2 className="font-semibold break-words">{group.modelName}</h2>
              {many ? <p className="text-sm break-words text-muted">Kolekcja: {group.collectionName}</p> : null}
              <ul>
                {group.sizes.map((line) => {
                  const row = (
                    <>
                      <span className="flex justify-between gap-4">
                        <span>{line.size}</span>
                        <span className="font-medium">{formatPieces(line.quantity)}</span>
                      </span>
                      {line.doneAt ? (
                        <span className="block text-sm break-words text-muted">
                          ✓ Zrealizowane: {when(line.doneAt)} · {line.doneBy}
                        </span>
                      ) : null}
                    </>
                  );

                  return (
                    <li key={line.id} className="border-b border-line">
                      {canWork ? (
                        <LineDone
                          done={line.doneAt !== null}
                          label={`${group.modelName}, rozmiar ${line.size}`}
                          save={setLineDone.bind(null, line.id)}
                        >
                          {row}
                        </LineDone>
                      ) : (
                        <div className="py-1.5">{row}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <p className="flex justify-between text-lg font-semibold">
            <span>Razem</span>
            <span>{formatPieces(sumPieces(order.lines))}</span>
          </p>
          {order.notes ? <p className="mt-4 text-sm break-words whitespace-pre-line">Uwagi do zlecenia: {order.notes}</p> : null}
        </section>

        <div className="space-y-6">
          <section className="card p-5">
            <h2 className="mb-2 font-semibold">Uwagi do realizacji</h2>
            {canWork ? (
              <WorkNotesForm action={saveWorkNotes.bind(null, id)} notes={order.workNotes ?? ""} />
            ) : (
              <p className="text-sm break-words whitespace-pre-line">{order.workNotes ?? "Brak uwag."}</p>
            )}
            {order.workNotesAt ? (
              <p className="mt-2 text-sm break-words text-muted">
                Ostatni zapis: {when(order.workNotesAt)} · {order.workNotesBy}
              </p>
            ) : null}
          </section>

          <section className="card p-5">
            <h2 className="mb-2 font-semibold">Wysyłka</h2>
            {order.sentAt ? (
              <p className="mb-3 text-sm">
                ✓ Ostatnio wysłane: {when(order.sentAt)}
                {order.mailError ? null : <span className="block break-words text-muted">{order.email}</span>}
              </p>
            ) : null}
            {order.mailError ? (
              <p role="alert" className="mb-3 rounded-lg bg-accent-soft p-3 text-sm break-words text-accent">
                {order.sentAt ? "Problem z ostatnią wysyłką." : "Zlecenie jest zapisane, ale mail nie wyszedł."}{" "}
                {order.mailError}
              </p>
            ) : null}
            {canSend ? (
              <SendOrderForm action={sendOrder.bind(null, id)} email={order.email} again={order.sentAt !== null} />
            ) : null}
          </section>
        </div>
      </div>

      {canManage ? (
        <div className="mt-8">
          <ConfirmAction
            action={deleteOrder.bind(null, id)}
            label="Usuń zlecenie"
            title={`Usunąć zlecenie ${number}?`}
            text="Zniknie też zapisany plik PDF. Wysłanego maila nie da się cofnąć."
            confirmLabel="Usuń"
            danger
            buttonClassName="btn-danger"
          />
        </div>
      ) : null}
    </>
  );
}
