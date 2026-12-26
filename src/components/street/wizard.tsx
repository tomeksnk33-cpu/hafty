"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { saveItem } from "@/app/street-autonomy/actions";
import type { StreetItem } from "@/lib/street/data";
import {
  anchorName,
  distanceCode,
  MAX_PLACEMENTS,
  MAX_SIZES,
  parseCm,
  placementColor,
  type Point,
  type StreetAsset,
} from "@/lib/street/geometry";

import { AssetImage } from "./asset-image";
import { AssetUpload } from "./asset-upload";
import { PlacementCanvas } from "./placement-canvas";
import { PlacementGraphics } from "./placement-graphics";

type SizeRow = { size: string; width: string; height: string };
type DistanceRow = { key: number; x: number; y: number; logoX: number; logoY: number; cm: string; label: string };

/** Logo w kreatorze. Liczby jako tekst, bo tak są wpisywane („5,5”). */
type Draft = {
  logo: StreetAsset;
  x: number;
  y: number;
  widthPct: number;
  rotation: number;
  notes: string;
  /** true = jeden wymiar dla wszystkich rozmiarów (`common`), false = osobne wiersze (`sizes`). */
  sameSize: boolean;
  common: { width: string; height: string };
  sizes: SizeRow[];
  distances: DistanceRow[];
};

const STEPS = ["Nazwa", "Model", "Logo", "Umiejscowienie", "Wymiary", "Podsumowanie"] as const;
const [NAME, MODEL, LOGO, PLACE, MEASURE, SUMMARY] = [0, 1, 2, 3, 4, 5];
const COMMON_SIZES = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];

const toText = (value: number) => String(value).replace(".", ",");
const roundCm = (value: number) => toText(Math.max(0.1, Math.round(value * 10) / 10));

/** Drugi bok liczony z proporcji obrazka, żeby logo się nie zniekształciło. */
function proportional(logo: StreetAsset, side: "width" | "height", value: string) {
  const cm = parseCm(value);
  const ratio = logo.height / logo.width;

  if (side === "width") return { width: value, height: cm ? roundCm(cm * ratio) : "" };
  return { width: cm ? roundCm(cm / ratio) : "", height: value };
}

function newDraft(logo: StreetAsset): Draft {
  return {
    logo,
    x: 50,
    y: 40,
    widthPct: 20,
    rotation: 0,
    notes: "",
    sameSize: true,
    common: { width: "", height: "" },
    sizes: [],
    distances: [],
  };
}

function fromItem(item: StreetItem): Draft[] {
  return item.placements.map((placement) => {
    const rows = placement.sizes.map((size) => ({
      size: size.size ?? "",
      width: toText(size.widthCm),
      height: toText(size.heightCm),
    }));
    const sameSize = placement.sizes.every((size) => size.size === null);

    return {
      logo: placement.logo,
      x: placement.x,
      y: placement.y,
      widthPct: placement.widthPct,
      rotation: placement.rotation,
      notes: placement.notes ?? "",
      sameSize,
      common: sameSize && rows[0] ? { width: rows[0].width, height: rows[0].height } : { width: "", height: "" },
      sizes: sameSize ? [] : rows,
      distances: placement.distances.map((distance, key) => ({
        ...distance,
        key,
        cm: toText(distance.cm),
        label: distance.label ?? "",
      })),
    };
  });
}

/** Czego brakuje w wymiarach logo; null = komplet. */
function measureProblem(draft: Draft) {
  const rows = draft.sameSize ? [{ size: "", ...draft.common }] : draft.sizes;

  if (rows.length === 0) return "Wybierz rozmiary ubrania i wpisz dla nich wymiary logo.";

  const badSize = rows.find((row) => !parseCm(row.width) || !parseCm(row.height));
  if (badSize) {
    return `Wpisz szerokość i wysokość logo w cm${badSize.size ? ` dla rozmiaru ${badSize.size}` : ""}, np. 8 albo 8,5.`;
  }

  if (draft.distances.length === 0) return "Zaznacz na rysunku przynajmniej jedną odległość.";

  if (draft.distances.some((distance) => !parseCm(distance.cm))) {
    return "Wpisz w cm wszystkie zaznaczone odległości, np. 5 albo 5,5.";
  }

  return null;
}

const toGraphics = (drafts: Draft[]) =>
  drafts.map((draft) => ({
    ...draft,
    distances: draft.distances.map((distance) => ({
      ...distance,
      text: parseCm(distance.cm) ? `${distance.cm.trim().replace(".", ",")} cm` : "? cm",
    })),
  }));

function AssetPicker({
  kind,
  assets,
  selected,
  onPick,
  onAdded,
}: {
  kind: "model" | "logo";
  assets: StreetAsset[];
  selected?: string;
  onPick: (asset: StreetAsset) => void;
  onAdded: (asset: StreetAsset) => void;
}) {
  const [query, setQuery] = useState("");
  const shown = assets.filter((asset) => asset.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className="space-y-4">
      {assets.length > 8 ? (
        <input
          type="search"
          className="input max-w-sm"
          placeholder="Szukaj po nazwie"
          aria-label="Szukaj po nazwie"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      ) : null}

      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {shown.map((asset) => (
          <li key={asset.id}>
            <button
              type="button"
              aria-pressed={asset.id === selected}
              onClick={() => onPick(asset)}
              className={`card block w-full overflow-hidden text-left hover:border-accent ${
                asset.id === selected ? "border-accent ring-2 ring-accent/30" : ""
              }`}
            >
              <AssetImage kind={kind} asset={asset} />
              <span className="block border-t border-line p-3 font-medium break-words">{asset.name}</span>
            </button>
          </li>
        ))}
      </ul>

      <AssetUpload kind={kind} onAdded={onAdded} />
    </div>
  );
}

function SizeInputs({
  logo,
  value,
  label,
  onChange,
}: {
  logo: StreetAsset;
  value: { width: string; height: string };
  label: string;
  onChange: (value: { width: string; height: string }) => void;
}) {
  return (
    <span className="flex items-center gap-2">
      {(["width", "height"] as const).map((side) => (
        <span key={side} className="flex items-center gap-2">
          {side === "height" ? <span className="text-muted">×</span> : null}
          <input
            className="input w-20"
            inputMode="decimal"
            placeholder={side === "width" ? "szer." : "wys."}
            aria-label={`${side === "width" ? "Szerokość" : "Wysokość"} logo w cm — ${label}`}
            value={value[side]}
            onChange={(event) => onChange(proportional(logo, side, event.target.value))}
          />
        </span>
      ))}
      <span className="text-sm text-muted">cm</span>
    </span>
  );
}

function SizesEditor({ draft, onChange }: { draft: Draft; onChange: (patch: Partial<Draft>) => void }) {
  const [custom, setCustom] = useState("");
  const chosen = draft.sizes.map((row) => row.size);

  function toggle(size: string) {
    if (chosen.includes(size)) {
      onChange({ sizes: draft.sizes.filter((row) => row.size !== size) });
    } else if (draft.sizes.length < MAX_SIZES) {
      const order = (name: string) => (COMMON_SIZES.includes(name) ? COMMON_SIZES.indexOf(name) : 99);
      const next = [...draft.sizes, { size, width: "", height: "" }];
      onChange({ sizes: next.sort((a, b) => order(a.size) - order(b.size)) });
    }
  }

  function addCustom() {
    const size = custom.trim();
    if (size && !chosen.includes(size)) toggle(size);
    setCustom("");
  }

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 font-semibold">Rozmiar logo</legend>

      <div className="flex flex-col gap-2 text-sm">
        {[
          { same: true, label: "Taki sam dla wszystkich rozmiarów" },
          { same: false, label: "Różny w zależności od rozmiaru ubrania" },
        ].map((option) => (
          <label key={option.label} className="flex items-center gap-2">
            <input
              type="radio"
              className="size-4 accent-accent"
              checked={draft.sameSize === option.same}
              onChange={() => onChange({ sameSize: option.same })}
            />
            {option.label}
          </label>
        ))}
      </div>

      {draft.sameSize ? (
        <SizeInputs
          logo={draft.logo}
          value={draft.common}
          label="wszystkie rozmiary"
          onChange={(common) => onChange({ common })}
        />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {[...COMMON_SIZES, ...chosen.filter((size) => !COMMON_SIZES.includes(size))].map((size) => (
              <button
                key={size}
                type="button"
                aria-pressed={chosen.includes(size)}
                onClick={() => toggle(size)}
                className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                  chosen.includes(size) ? "border-accent bg-accent text-white" : "border-line bg-surface"
                }`}
              >
                {size}
              </button>
            ))}
            <input
              className="input w-28 py-1.5 text-sm"
              placeholder="inny, np. 128"
              aria-label="Dodaj inny rozmiar ubrania"
              maxLength={20}
              value={custom}
              onChange={(event) => setCustom(event.target.value)}
              onBlur={addCustom}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addCustom();
                }
              }}
            />
          </div>

          <ul className="space-y-2">
            {draft.sizes.map((row) => (
              <li key={row.size} className="flex items-center gap-3">
                <span className="w-14 truncate font-medium">{row.size}</span>
                <SizeInputs
                  logo={draft.logo}
                  value={row}
                  label={row.size}
                  onChange={(value) =>
                    onChange({
                      sizes: draft.sizes.map((item) => (item.size === row.size ? { ...item, ...value } : item)),
                    })
                  }
                />
              </li>
            ))}
          </ul>
        </>
      )}

      <p className="field-hint">Wpisz jeden bok — drugi policzy się z proporcji logo.</p>
    </fieldset>
  );
}

/**
 * Kreator: nazwa → model → logo → umiejscowienie → wymiary → podsumowanie.
 * Bez `collection` zakłada nową kolekcję, z `item` edytuje zapisany model.
 */
export function StreetWizard({
  models: initialModels,
  logos: initialLogos,
  collection,
  item,
}: {
  models: StreetAsset[];
  logos: StreetAsset[];
  collection?: { id: string; name: string };
  item?: StreetItem;
}) {
  const router = useRouter();
  const [models, setModels] = useState(initialModels);
  const [logos, setLogos] = useState(initialLogos);
  const [step, setStep] = useState(item ? SUMMARY : collection ? MODEL : NAME);
  const [name, setName] = useState(collection?.name ?? "");
  const [model, setModel] = useState<StreetAsset | null>(item?.model ?? null);
  const [drafts, setDrafts] = useState<Draft[]>(() => (item ? fromItem(item) : []));
  /** Numer edytowanego logo; równy `drafts.length`, gdy dopiero je wybieramy. */
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const nextKey = useRef(1000);
  const draft = drafts[active] as Draft | undefined;

  function go(target: number) {
    setError(null);
    setStep(target);
    window.scrollTo({ top: 0 });
  }

  function patch(changes: Partial<Draft> | ((current: Draft) => Partial<Draft>)) {
    setError(null);
    setDrafts((current) =>
      current.map((item, index) =>
        index === active ? { ...item, ...(typeof changes === "function" ? changes(item) : changes) } : item,
      ),
    );
  }

  function pickModel(next: StreetAsset) {
    // Zaznaczone punkty dotyczą konkretnego zdjęcia — na innym modelu byłyby fałszywe.
    if (model && model.id !== next.id) {
      setDrafts((current) => current.map((item) => ({ ...item, distances: [] })));
    }
    setModel(next);
    if (drafts.length === 0) return go(LOGO);
    setActive(0);
    go(PLACE);
  }

  function pickLogo(logo: StreetAsset) {
    if (draft) {
      // Inne proporcje: szerokości zostają, wysokości liczymy od nowa.
      if (draft.logo.id !== logo.id) {
        patch((current) => ({
          logo,
          common: proportional(logo, "width", current.common.width),
          sizes: current.sizes.map((row) => ({ ...row, ...proportional(logo, "width", row.width) })),
        }));
      }
    } else {
      setDrafts((current) => [...current, newDraft(logo)]);
    }
    go(PLACE);
  }

  function addDistance(point: Point, anchor: Point) {
    const key = nextKey.current++;
    patch((current) => ({
      distances: [...current.distances, { key, ...point, logoX: anchor.x, logoY: anchor.y, cm: "", label: "" }],
    }));
  }

  function patchDistance(key: number, changes: Partial<DistanceRow>) {
    patch((current) => ({
      distances: current.distances.map((row) => (row.key === key ? { ...row, ...changes } : row)),
    }));
  }

  function removeDraft(index: number) {
    const rest = drafts.filter((_, i) => i !== index);
    setDrafts(rest);
    setActive(0);
    go(rest.length > 0 ? SUMMARY : LOGO);
  }

  function next() {
    if (step === NAME && !name.trim()) return setError("Podaj nazwę kolekcji.");
    if (step === MODEL && !model) return setError("Wybierz model.");
    if (step === LOGO && !draft) return setError("Wybierz logo.");
    if (step === MEASURE && draft) {
      const problem = measureProblem(draft);
      if (problem) return setError(problem);
    }
    go(step + 1);
  }

  function back() {
    // Rezygnacja z dodawania kolejnego logo wraca do podsumowania.
    if (step === LOGO && !draft && drafts.length > 0) {
      setActive(0);
      return go(SUMMARY);
    }
    go(step - 1);
  }

  function save(addNext: boolean) {
    if (!model) return go(MODEL);

    const bad = drafts.findIndex((item) => measureProblem(item) !== null);
    if (bad >= 0) {
      setActive(bad);
      go(MEASURE);
      return setError(`Logo ${bad + 1}: ${measureProblem(drafts[bad])}`);
    }

    setError(null);
    startTransition(async () => {
      const result = await saveItem({
        collectionId: collection?.id ?? null,
        collectionName: name,
        itemId: item?.id ?? null,
        modelId: model.id,
        placements: drafts.map((row) => ({
          logoId: row.logo.id,
          x: row.x,
          y: row.y,
          widthPct: row.widthPct,
          rotation: row.rotation,
          notes: row.notes,
          sizes: (row.sameSize ? [{ size: null, ...row.common }] : row.sizes).map((size) => ({
            size: size.size,
            widthCm: parseCm(size.width) ?? 0,
            heightCm: parseCm(size.height) ?? 0,
          })),
          distances: row.distances.map((distance) => ({
            x: distance.x,
            y: distance.y,
            logoX: distance.logoX as 0 | 0.5 | 1,
            logoY: distance.logoY as 0 | 0.5 | 1,
            cm: parseCm(distance.cm) ?? 0,
            label: distance.label,
          })),
        })),
      }).catch(() => ({ error: "Nie udało się zapisać. Sprawdź internet i spróbuj ponownie." }));

      if ("error" in result) return setError(result.error);

      const base = `/street-autonomy/kolekcje/${result.collectionId}`;
      // `po` zmienia klucz kreatora, więc następny model zaczyna się od pustego formularza.
      router.push(addNext ? `${base}/dodaj?po=${result.itemId}` : base);
    });
  }

  const firstStep = collection ? MODEL : NAME;

  return (
    <div className="space-y-6">
      <ol className="flex gap-1 overflow-x-auto text-sm">
        {STEPS.map((label, index) =>
          index < firstStep ? null : (
            <li
              key={label}
              aria-current={index === step ? "step" : undefined}
              className={`shrink-0 rounded-full px-3 py-1.5 font-medium ${
                index === step ? "bg-accent text-white" : index < step ? "bg-accent-soft text-accent" : "text-muted"
              }`}
            >
              {index - firstStep + 1}. {label}
            </li>
          ),
        )}
      </ol>

      {step === NAME ? (
        <form
          className="card max-w-xl p-5"
          onSubmit={(event) => {
            event.preventDefault();
            next();
          }}
        >
          <label className="field-label text-base" htmlFor="collection-name">
            Jak nazywa się kolekcja?
          </label>
          <input
            id="collection-name"
            autoFocus
            className="input text-lg"
            placeholder="np. Wiosna 2027"
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </form>
      ) : null}

      {step === MODEL ? (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Wybierz model</h2>
          {model && drafts.some((row) => row.distances.length > 0) ? (
            <p className="mb-3 text-sm text-muted">Zmiana modelu usunie zaznaczone odległości.</p>
          ) : null}
          <AssetPicker
            kind="model"
            assets={models}
            selected={model?.id}
            onPick={pickModel}
            onAdded={(asset) => {
              setModels((current) => [asset, ...current]);
              pickModel(asset);
            }}
          />
        </section>
      ) : null}

      {step === LOGO ? (
        <section>
          <h2 className="mb-3 text-lg font-semibold">
            Wybierz logo{drafts.length > 0 ? ` nr ${active + 1}` : ""} na: {model?.name}
          </h2>
          <AssetPicker
            kind="logo"
            assets={logos}
            selected={draft?.logo.id}
            onPick={pickLogo}
            onAdded={(asset) => {
              setLogos((current) => [asset, ...current]);
              pickLogo(asset);
            }}
          />
        </section>
      ) : null}

      {step === PLACE && model && draft ? (
        <section className="grid gap-6 md:grid-cols-[3fr_2fr]">
          <PlacementCanvas
            mode="place"
            model={model}
            placements={toGraphics(drafts)}
            active={active}
            onMove={(point) => patch(point)}
          />
          <div className="card h-fit space-y-5 p-5">
            <h2 className="text-lg font-semibold">Umieść logo: {draft.logo.name}</h2>
            <label className="block">
              <span className="field-label">Wielkość na rysunku</span>
              <input
                type="range"
                min={2}
                max={100}
                step={0.5}
                className="w-full accent-accent"
                value={draft.widthPct}
                onChange={(event) => patch({ widthPct: Number(event.target.value) })}
              />
              <span className="field-hint block">Tylko podgląd. Prawdziwy wymiar w cm wpiszesz w następnym kroku.</span>
            </label>
            <label className="block">
              <span className="field-label">Obrót: {draft.rotation}°</span>
              <input
                type="range"
                min={-180}
                max={180}
                step={1}
                className="w-full accent-accent"
                value={draft.rotation}
                onChange={(event) => patch({ rotation: Number(event.target.value) })}
              />
            </label>
            {draft.rotation !== 0 ? (
              <button type="button" className="btn-secondary" onClick={() => patch({ rotation: 0 })}>
                Wyprostuj
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {step === MEASURE && model && draft ? (
        <section className="grid gap-6 md:grid-cols-[3fr_2fr]">
          <PlacementCanvas
            mode="measure"
            model={model}
            placements={toGraphics(drafts)}
            active={active}
            onAdd={addDistance}
            onMovePoint={(index, point) => patchDistance(draft.distances[index].key, point)}
          />
          <div className="card h-fit space-y-6 p-5">
            <SizesEditor draft={draft} onChange={patch} />

            <fieldset>
              <legend className="mb-2 font-semibold">Odległości</legend>
              {draft.distances.length === 0 ? (
                <p className="text-sm text-muted">
                  Kliknij na rysunku punkt na ubraniu, potem logo. Tu wpiszesz, ile to centymetrów. Możesz dodać
                  kilka odległości.
                </p>
              ) : (
                <ul className="space-y-3">
                  {draft.distances.map((row, index) => (
                    <li key={row.key} className="rounded-lg border border-line p-3">
                      <div className="flex items-center gap-2">
                        <strong style={{ color: placementColor(active) }}>{distanceCode(active, index)}</strong>
                        <input
                          // Nowo zaznaczona odległość od razu czeka na wpisanie centymetrów.
                          autoFocus={row.cm === ""}
                          className="input w-20"
                          inputMode="decimal"
                          placeholder="np. 5"
                          aria-label={`Odległość ${distanceCode(active, index)} w cm`}
                          value={row.cm}
                          onChange={(event) => patchDistance(row.key, { cm: event.target.value })}
                        />
                        <span className="text-sm text-muted">cm</span>
                        <button
                          type="button"
                          className="ml-auto text-sm text-accent hover:underline"
                          onClick={() =>
                            patch((current) => ({
                              distances: current.distances.filter((item) => item.key !== row.key),
                            }))
                          }
                        >
                          Usuń
                        </button>
                      </div>
                      <div className="mt-2 flex items-center gap-2 text-sm">
                        <span className="text-muted">od</span>
                        <input
                          className="input min-w-0 flex-1 py-1.5 text-sm"
                          placeholder="np. dołu rękawa (opcjonalnie)"
                          aria-label={`Od czego mierzona odległość ${distanceCode(active, index)}`}
                          maxLength={100}
                          value={row.label}
                          onChange={(event) => patchDistance(row.key, { label: event.target.value })}
                        />
                      </div>
                      <p className="mt-1 text-sm text-muted">
                        do {anchorName({ x: row.logoX, y: row.logoY })}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>

            <label className="block">
              <span className="field-label">Uwagi dla wykonawcy (opcjonalnie)</span>
              <textarea
                className="input"
                rows={2}
                maxLength={1000}
                value={draft.notes}
                onChange={(event) => patch({ notes: event.target.value })}
              />
            </label>
          </div>
        </section>
      ) : null}

      {step === SUMMARY && model ? (
        <section className="grid gap-6 md:grid-cols-[3fr_2fr]">
          <svg
            viewBox={`0 0 ${model.width} ${model.height}`}
            role="img"
            aria-label={`Podgląd: ${model.name}`}
            className="block h-auto w-full rounded-lg border border-line bg-white"
            style={{ maxWidth: `calc(75vh * ${model.width / model.height})` }}
          >
            <PlacementGraphics model={model} placements={toGraphics(drafts)} />
          </svg>
          <div className="space-y-4">
            <div className="card p-5">
              <p className="text-sm text-muted">Kolekcja: {name}</p>
              <h2 className="text-lg font-semibold">{model.name}</h2>
              <button type="button" className="text-sm text-accent hover:underline" onClick={() => go(MODEL)}>
                Zmień model
              </button>
              <ul className="mt-4 space-y-3">
                {drafts.map((row, index) => (
                  <li key={index} className="flex items-center gap-3 border-t border-line pt-3">
                    <span
                      className="flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                      style={{ backgroundColor: placementColor(index) }}
                    >
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words">{row.logo.name}</span>
                      {measureProblem(row) ? (
                        <span className="field-error block">Brakuje wymiarów</span>
                      ) : (
                        <span className="block text-sm text-muted">Odległości: {row.distances.length}</span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="text-sm text-accent hover:underline"
                      onClick={() => {
                        setActive(index);
                        go(PLACE);
                      }}
                    >
                      Popraw
                    </button>
                    <button
                      type="button"
                      className="text-sm text-muted hover:text-accent"
                      onClick={() => {
                        if (window.confirm(`Usunąć logo „${row.logo.name}” z tego modelu?`)) removeDraft(index);
                      }}
                    >
                      Usuń
                    </button>
                  </li>
                ))}
              </ul>
              {drafts.length < MAX_PLACEMENTS ? (
                <button
                  type="button"
                  className="btn-secondary mt-4 w-full"
                  onClick={() => {
                    setActive(drafts.length);
                    go(LOGO);
                  }}
                >
                  + Kolejne logo na tym modelu
                </button>
              ) : null}
            </div>

            <button type="button" className="btn-primary w-full py-3" disabled={pending} onClick={() => save(false)}>
              {pending ? "Zapisuję…" : "Zapisz"}
            </button>
            {item ? null : (
              <button
                type="button"
                className="btn-secondary w-full py-3"
                disabled={pending}
                onClick={() => save(true)}
              >
                Zapisz i dodaj następny model
              </button>
            )}
          </div>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-lg bg-accent-soft px-4 py-3 font-medium text-accent">
          {error}
        </p>
      ) : null}

      <div className="flex justify-between gap-3 border-t border-line pt-4">
        {step > firstStep ? (
          <button type="button" className="btn-secondary" disabled={pending} onClick={back}>
            ← Wstecz
          </button>
        ) : (
          <Link
            href={collection ? `/street-autonomy/kolekcje/${collection.id}` : "/street-autonomy/kolekcje"}
            className="btn-secondary"
          >
            Anuluj
          </Link>
        )}
        {step < SUMMARY ? (
          <button type="button" className="btn-primary px-6" onClick={next}>
            Dalej →
          </button>
        ) : null}
      </div>
    </div>
  );
}
