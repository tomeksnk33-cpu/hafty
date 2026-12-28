"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { createOrder } from "@/app/street-autonomy/zlecenia/actions";
import type { StreetItem } from "@/lib/street/data";
import { formatCm, MAX_SIZES } from "@/lib/street/geometry";
import {
  EMAIL_PROBLEM,
  formatPieces,
  logoSizeFor,
  MAX_ORDER_ITEMS,
  orderSizes,
  parseEmails,
  parseQuantity,
  sumPieces,
} from "@/lib/street/orders";

import { PlacementGraphics } from "./placement-graphics";

type Collection = { id: string; name: string; items: StreetItem[] };

/** Rozmiary modelu z ilościami tak, jak je wpisano; puste = nie zamawiamy. */
type Entry = { itemId: string; rows: { size: string; quantity: string }[] };

const STEPS = ["Kolekcja", "Model", "Rozmiary i ilości", "Podsumowanie"] as const;
const [COLLECTION, MODEL, SIZES, SUMMARY] = [0, 1, 2, 3];

const filled = (entry: Entry) => entry.rows.filter((row) => row.quantity.trim() !== "");
const pieces = (entry: Entry) => sumPieces(filled(entry).map((row) => ({ quantity: parseQuantity(row.quantity) ?? 0 })));

/** Co poprawić w ilościach; null = w porządku. */
function entryProblem(entry: Entry) {
  const rows = filled(entry);
  if (rows.length === 0) return "Wpisz ilość przynajmniej dla jednego rozmiaru.";

  const bad = rows.find((row) => parseQuantity(row.quantity) === null);
  return bad ? `Rozmiar ${bad.size}: ilość musi być liczbą całkowitą większą od zera.` : null;
}

function Drawing({ item, distances = false }: { item: StreetItem; distances?: boolean }) {
  return (
    <svg viewBox={`0 0 ${item.model.width} ${item.model.height}`} className="size-full" aria-hidden>
      <PlacementGraphics
        model={item.model}
        placements={item.placements.map((placement) => ({
          ...placement,
          distances: distances ? placement.distances.map((row) => ({ ...row, text: formatCm(row.cm) })) : [],
        }))}
      />
    </svg>
  );
}

/** Kreator zlecenia: kolekcja → model → rozmiary i ilości → podsumowanie z wysyłką PDF. */
export function OrderWizard({
  collections,
  initialCollection,
  lastEmail,
}: {
  collections: Collection[];
  initialCollection?: string;
  lastEmail: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState(initialCollection ? MODEL : COLLECTION);
  const [collectionId, setCollectionId] = useState(initialCollection ?? "");
  const [entries, setEntries] = useState<Entry[]>([]);
  /** Edytowany model; do zlecenia trafia dopiero po „Dalej”. */
  const [draft, setDraft] = useState<Entry | null>(null);
  const [custom, setCustom] = useState("");
  const [email, setEmail] = useState(lastEmail);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const collection = collections.find((entry) => entry.id === collectionId);
  /** Modele zlecenia mogą pochodzić z różnych kolekcji. */
  const collectionOf = (entry: Entry) => collections.find(({ items }) => items.some((item) => item.id === entry.itemId));
  const itemOf = (entry: Entry) => collectionOf(entry)?.items.find((item) => item.id === entry.itemId);
  const available = collections.reduce((sum, { items }) => sum + items.length, 0);
  const draftItem = draft ? itemOf(draft) : undefined;

  function go(target: number) {
    setError(null);
    setStep(target);
    window.scrollTo({ top: 0 });
  }

  function pickCollection(id: string) {
    setCollectionId(id);
    go(MODEL);
  }

  function pickItem(item: StreetItem) {
    const existing = entries.find((entry) => entry.itemId === item.id);
    if (!existing && entries.length >= MAX_ORDER_ITEMS) {
      return setError(`W zleceniu może być najwyżej ${MAX_ORDER_ITEMS} modeli.`);
    }
    setDraft(existing ?? { itemId: item.id, rows: orderSizes(item.placements).sizes.map((size) => ({ size, quantity: "" })) });
    setCustom("");
    go(SIZES);
  }

  function addCustom() {
    const size = custom.trim();
    setCustom("");
    if (!draft || !size || draft.rows.some((row) => row.size.toLowerCase() === size.toLowerCase())) return;
    if (draft.rows.length >= MAX_SIZES) return setError(`Możesz podać najwyżej ${MAX_SIZES} rozmiarów.`);
    setDraft({ ...draft, rows: [...draft.rows, { size, quantity: "" }] });
  }

  function saveDraft() {
    if (!draft) return;
    const problem = entryProblem(draft);
    if (problem) return setError(problem);

    setEntries((current) =>
      current.some((entry) => entry.itemId === draft.itemId)
        ? current.map((entry) => (entry.itemId === draft.itemId ? draft : entry))
        : [...current, draft],
    );
    go(SUMMARY);
  }

  function send() {
    if (!parseEmails(email)) return setError(EMAIL_PROBLEM);

    setError(null);
    startTransition(async () => {
      const result = await createOrder({
        email,
        notes,
        items: entries.map((entry) => ({
          itemId: entry.itemId,
          sizes: filled(entry).map((row) => ({ size: row.size, quantity: parseQuantity(row.quantity) ?? 0 })),
        })),
      }).catch(() => ({
        // Odpowiedź mogła zginąć już po zapisaniu — bez tej wskazówki łatwo wysłać zlecenie dwa razy.
        error: "Brak odpowiedzi serwera. Zanim spróbujesz ponownie, sprawdź na liście zleceń, czy to zlecenie już tam jest.",
      }));

      if ("error" in result) return setError(result.error);
      router.push(`/street-autonomy/zlecenia/${result.id}`);
    });
  }

  function back() {
    // Na wyborze kolekcji z niepustym zleceniem: rezygnacja z dodawania kolejnego modelu.
    if (step === COLLECTION) return go(SUMMARY);
    if (step === SUMMARY) return go(COLLECTION);
    go(step - 1);
  }

  return (
    <div className="space-y-6">
      <ol className="flex gap-1 overflow-x-auto text-sm">
        {STEPS.map((label, index) => (
          <li
            key={label}
            aria-current={index === step ? "step" : undefined}
            className={`shrink-0 rounded-full px-3 py-1.5 font-medium ${
              index === step ? "bg-accent text-white" : index < step ? "bg-accent-soft text-accent" : "text-muted"
            }`}
          >
            {index + 1}. {label}
          </li>
        ))}
      </ol>

      {step === COLLECTION ? (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Wybierz kolekcję</h2>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {collections.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  aria-pressed={entry.id === collectionId}
                  onClick={() => pickCollection(entry.id)}
                  className={`card block w-full overflow-hidden text-left hover:border-accent ${
                    entry.id === collectionId ? "border-accent ring-2 ring-accent/30" : ""
                  }`}
                >
                  <span className="block aspect-square bg-white p-2">
                    <Drawing item={entry.items[0]} />
                  </span>
                  <span className="block border-t border-line p-3">
                    <span className="block font-medium break-words">{entry.name}</span>
                    <span className="block text-sm text-muted">Modele: {entry.items.length}</span>
                    {entries.some((row) => collectionOf(row)?.id === entry.id) ? (
                      <span className="block text-sm text-accent">
                        ✓ W zleceniu: {entries.filter((row) => collectionOf(row)?.id === entry.id).length}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {step === MODEL && collection ? (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Wybierz model z kolekcji: {collection.name}</h2>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {collection.items.map((item) => {
              const entry = entries.find((row) => row.itemId === item.id);

              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => pickItem(item)}
                    className={`card block w-full overflow-hidden text-left hover:border-accent ${
                      entry ? "border-accent" : ""
                    }`}
                  >
                    <span className="block aspect-square bg-white p-2">
                      <Drawing item={item} />
                    </span>
                    <span className="block border-t border-line p-3">
                      <span className="block font-medium break-words">{item.model.name}</span>
                      {entry ? (
                        <span className="text-sm text-accent">✓ W zleceniu: {formatPieces(pieces(entry))}</span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {step === SIZES && draft && draftItem ? (
        <section className="grid items-start gap-6 md:grid-cols-[2fr_3fr]">
          <div className="card order-last overflow-hidden bg-white p-2 md:order-none">
            <Drawing item={draftItem} distances />
          </div>
          <form
            className="card p-5"
            onSubmit={(event) => {
              event.preventDefault();
              saveDraft();
            }}
          >
            <h2 className="mb-1 text-lg font-semibold">{draftItem.model.name}</h2>
            <p className="mb-4 text-sm text-muted">Wpisz ilość przy rozmiarach, które zlecasz. Resztę zostaw pustą.</p>

            {draft.rows.length === 0 ? (
              <p className="text-sm text-accent">
                Logo na tym modelu nie mają ani jednego wspólnego rozmiaru ubrania. Uzupełnij wymiary logo w kolekcji.
              </p>
            ) : null}
            <ul className="space-y-2">
              {draft.rows.map((row, index) => (
                <li key={row.size} className="flex flex-wrap items-center gap-3">
                  <span className="w-16 font-medium break-words">{row.size}</span>
                  <input
                    className="input w-28"
                    inputMode="numeric"
                    autoFocus={index === 0}
                    placeholder="0"
                    maxLength={8}
                    aria-label={`Ilość — rozmiar ${row.size}`}
                    value={row.quantity}
                    onChange={(event) => {
                      const quantity = event.target.value;
                      setError(null);
                      setDraft({ ...draft, rows: draft.rows.map((item, i) => (i === index ? { ...item, quantity } : item)) });
                    }}
                  />
                  <span className="text-sm text-muted">szt.</span>
                  <span className="text-xs text-muted">
                    {draftItem.placements
                      .map((placement, logoIndex) => {
                        const size = logoSizeFor(placement, row.size);
                        return size ? `logo ${logoIndex + 1}: ${formatCm(size.widthCm)} × ${formatCm(size.heightCm)}` : "";
                      })
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>

            {orderSizes(draftItem.placements).custom ? (
              <div className="mt-3 flex gap-2">
                <input
                  className="input w-36"
                  placeholder="inny, np. 128"
                  aria-label="Inny rozmiar"
                  maxLength={20}
                  value={custom}
                  onChange={(event) => setCustom(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addCustom();
                    }
                  }}
                />
                <button type="button" className="btn-secondary" onClick={addCustom}>
                  Dodaj rozmiar
                </button>
              </div>
            ) : (
              <p className="field-hint mt-3">
                Widać tylko rozmiary, dla których w kolekcji podano wymiary logo. Inne dodasz, edytując kolekcję.
              </p>
            )}

            <p className="mt-4 border-t border-line pt-3 font-semibold">Razem: {formatPieces(pieces(draft))}</p>
          </form>
        </section>
      ) : null}

      {step === SUMMARY ? (
        <section className="grid items-start gap-6 md:grid-cols-[3fr_2fr]">
          <div className="card p-5">
            <ul>
              {entries.map((entry) => {
                const item = itemOf(entry);
                if (!item) return null;

                return (
                  <li key={entry.itemId} className="flex gap-4 border-b border-line py-4">
                    <span className="size-20 shrink-0">
                      <Drawing item={item} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold break-words">{item.model.name}</p>
                      <p className="text-sm break-words text-muted">Kolekcja: {collectionOf(entry)?.name}</p>
                      <p className="text-sm break-words">
                        {filled(entry)
                          .map((row) => `${row.size}: ${formatPieces(parseQuantity(row.quantity) ?? 0)}`)
                          .join(" · ")}
                      </p>
                      <p className="text-sm font-medium">Razem: {formatPieces(pieces(entry))}</p>
                      <div className="mt-1 flex gap-4 text-sm">
                        <button type="button" className="text-accent hover:underline" onClick={() => pickItem(item)}>
                          Popraw
                        </button>
                        <button
                          type="button"
                          className="text-muted hover:text-accent"
                          onClick={() => {
                            const rest = entries.filter((row) => row.itemId !== entry.itemId);
                            setEntries(rest);
                            if (rest.length === 0) go(COLLECTION);
                          }}
                        >
                          Usuń
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="mt-4 flex justify-between text-lg font-semibold">
              <span>Razem</span>
              <span>{formatPieces(entries.reduce((sum, entry) => sum + pieces(entry), 0))}</span>
            </p>
            {entries.length < Math.min(available, MAX_ORDER_ITEMS) ? (
              <button type="button" className="btn-secondary mt-4 w-full" onClick={() => go(COLLECTION)}>
                + Kolejny model (z dowolnej kolekcji)
              </button>
            ) : null}
          </div>

          <form
            className="card space-y-4 p-5"
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            <label className="block">
              <span className="field-label">Uwagi do zlecenia (opcjonalnie)</span>
              <textarea
                className="input"
                rows={3}
                maxLength={2000}
                placeholder="np. termin wykonania"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </label>
            <label className="block">
              <span className="field-label">Wyślij PDF na adres e-mail</span>
              <input
                className="input"
                inputMode="email"
                placeholder="np. produkcja@firma.pl"
                value={email}
                onChange={(event) => {
                  setError(null);
                  setEmail(event.target.value);
                }}
              />
              <span className="field-hint block">Kilka adresów oddziel przecinkami.</span>
            </label>
            <button type="submit" className="btn-primary w-full py-3" disabled={pending}>
              {pending ? "Przygotowuję PDF i wysyłam…" : "Zapisz i wyślij zlecenie"}
            </button>
          </form>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-lg bg-accent-soft px-4 py-3 text-sm font-medium text-accent">
          {error}
        </p>
      ) : null}

      <div className="flex justify-between gap-3">
        {step === COLLECTION && entries.length === 0 ? <span /> : (
          <button type="button" className="btn-secondary" disabled={pending} onClick={back}>
            {step === COLLECTION ? "← Wróć do podsumowania" : "← Wstecz"}
          </button>
        )}
        {step === SIZES && draft && draft.rows.length > 0 ? (
          <button type="button" className="btn-primary" onClick={saveDraft}>
            Dalej →
          </button>
        ) : null}
      </div>
    </div>
  );
}
