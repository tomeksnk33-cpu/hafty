"use client";

import { useId, useState } from "react";

import type { StreetAsset } from "@/lib/street/geometry";
import { prepareImage } from "@/lib/street/prepare-image";

const TEXT = {
  model: {
    title: "Dodaj model",
    placeholder: "np. Bluza oversize czarna — przód",
    hint: "Zdjęcie na wprost, z całym ubraniem. Przód i tył dodaj jako osobne modele.",
  },
  logo: {
    title: "Dodaj logo",
    placeholder: "np. SA — białe",
    hint: "Najlepiej PNG z przezroczystym tłem. Pusty margines wokół logo obcinamy automatycznie.",
  },
};

export function AssetUpload({
  kind,
  onAdded,
}: {
  kind: "model" | "logo";
  onAdded: (asset: StreetAsset) => void;
}) {
  const id = useId();
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = TEXT[kind];

  async function upload() {
    if (!name.trim()) return setError("Podaj nazwę.");
    if (!file) return setError("Wybierz obrazek.");

    setBusy(true);
    setError(null);

    try {
      const image = await prepareImage(kind, file);
      const body = new FormData();
      body.set("kind", kind);
      body.set("name", name.trim());
      body.set("width", String(image.width));
      body.set("height", String(image.height));
      body.set("file", new File([image.blob], kind === "model" ? "model.jpg" : "logo.png", { type: image.blob.type }));

      const response = await fetch("/api/street-autonomy/obrazki", { method: "POST", body });
      const data = (await response.json().catch(() => null)) as (StreetAsset & { error?: string }) | null;

      if (!response.ok || !data) throw new Error(data?.error ?? "Nie udało się wysłać obrazka.");

      setName("");
      setFile(null);
      onAdded(data);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Nie udało się wysłać obrazka.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void upload();
      }}
    >
      <p className="mb-3 font-medium">{text.title}</p>
      <div className="flex flex-wrap items-center gap-3">
        <input
          className="input min-w-0 flex-1 basis-60"
          aria-label="Nazwa"
          placeholder={text.placeholder}
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <label htmlFor={id} className="btn-secondary max-w-full cursor-pointer">
          <span className="truncate">{file ? `✓ ${file.name}` : "Wybierz obrazek"}</span>
        </label>
        <input
          id={id}
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={busy}
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setError(null);
            event.target.value = "";
          }}
        />
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "Zapisuję…" : "Dodaj"}
        </button>
      </div>
      <p className="field-hint">{text.hint}</p>
      {error ? (
        <p role="alert" className="field-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
