import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { del, get, put } from "@vercel/blob";

export type StoredFile = {
  url: string;
  pathname: string;
};

/**
 * Na produkcji pliki idą do prywatnego magazynu Vercel Blob. Lokalnie, gdy
 * magazyn nie jest podłączony, lądują w `public/uploads`, dzięki czemu całą
 * aplikację można przetestować bez konta w chmurze. Cała różnica jest zamknięta
 * w tym module, a pliki w obu przypadkach podaje trasa `/pliki/...`.
 *
 * Vercel podłącza magazyn przez BLOB_STORE_ID (logowanie OIDC, bez stałego
 * tokenu) albo — starszym sposobem — przez BLOB_READ_WRITE_TOKEN.
 */
function usingBlob() {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

/** Adres pliku w aplikacji; trasa pod nim sprawdza logowanie i uprawnienia. */
export function fileUrl(pathname: string) {
  return `/pliki/${pathname}`;
}

function localPath(pathname: string) {
  return path.join(process.cwd(), "public", "uploads", pathname);
}

/** Zostawia tylko bezpieczne znaki, zachowując rozszerzenie pliku. */
function safeFileName(name: string) {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[^\w.\-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+/, "")
    .slice(-80);

  return cleaned || "plik";
}

export async function saveFile(folder: string, file: File): Promise<StoredFile> {
  const pathname = `${folder}/${randomUUID()}-${safeFileName(file.name)}`;

  if (usingBlob()) {
    const blob = await put(pathname, file, {
      access: "private",
      addRandomSuffix: false,
      contentType: file.type || undefined,
    });

    return { url: fileUrl(blob.pathname), pathname: blob.pathname };
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "Brak BLOB_STORE_ID. Na produkcji podłącz Vercel Blob do projektu — " +
        "zapis na dysk serwera nie zadziała, bo system plików jest tylko do odczytu.",
    );
  }

  const target = localPath(pathname);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, Buffer.from(await file.arrayBuffer()));

  return { url: fileUrl(pathname), pathname };
}

const LOCAL_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
};

/** Zawartość pliku z magazynu albo `null`, gdy go nie ma. */
export async function openFile(pathname: string): Promise<{ body: BodyInit; contentType: string } | null> {
  if (usingBlob()) {
    const result = await get(pathname, { access: "private" });

    return result?.stream ? { body: result.stream, contentType: result.blob.contentType } : null;
  }

  try {
    return {
      body: new Uint8Array(await readFile(localPath(pathname))),
      contentType: LOCAL_TYPES[path.extname(pathname).toLowerCase()] ?? "application/octet-stream",
    };
  } catch {
    return null;
  }
}

/**
 * Kasuje pliki osierocone po usunięciu rekordu. Nie przerywa operacji przy
 * błędzie — rekord w bazie już zniknął, a nieusunięty plik to najwyżej
 * zajęte miejsce, nie utrata danych.
 */
export async function removeFiles(files: StoredFile[]) {
  if (files.length === 0) return;

  try {
    if (usingBlob()) {
      await del(files.map((file) => file.pathname));
      return;
    }

    await Promise.all(
      files.map((file) =>
        unlink(localPath(file.pathname)).catch(() => undefined),
      ),
    );
  } catch (error) {
    console.error("Nie udało się usunąć plików z magazynu:", error);
  }
}
