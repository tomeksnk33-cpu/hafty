import { getCurrentUser, type SessionUser } from "@/lib/auth";
import { ORDER_PHOTO_FOLDER } from "@/lib/orders";
import { openFile } from "@/lib/storage";
import { STREET_FOLDER } from "@/lib/street/schema";

/**
 * Kto może otworzyć plik z danego folderu. Klient haftów widzi tylko folder
 * zleceń; adres pliku zawiera losowe UUID, więc cudzego zdjęcia nie odgadnie.
 */
function canOpen(user: SessionUser, folder: string) {
  switch (folder) {
    case STREET_FOLDER:
      return user.canUseStreetAutonomy;
    case ORDER_PHOTO_FOLDER:
      return user.canUseEmbroidery || user.clientId !== null;
    case "zdjecia":
    case "projekty":
      return user.canUseEmbroidery;
    default:
      return false;
  }
}

/** Podaje plik z prywatnego magazynu zalogowanej osobie z uprawnieniem. */
export async function GET(_request: Request, { params }: { params: Promise<{ sciezka: string[] }> }) {
  const [user, { sciezka }] = await Promise.all([getCurrentUser(), params]);

  if (!user) return new Response("Zaloguj się ponownie.", { status: 401 });
  if (!canOpen(user, sciezka[0])) return new Response("Brak dostępu.", { status: 403 });

  // Takie nazwy nadaje saveFile; nic innego (np. „..”) nie trafia do magazynu.
  if (!sciezka.every((part) => /^\w[\w.-]*$/.test(part))) {
    return new Response("Nie ma takiego pliku.", { status: 404 });
  }

  try {
    const file = await openFile(sciezka.join("/"));
    if (!file) return new Response("Nie ma takiego pliku.", { status: 404 });

    const isImage = file.contentType.startsWith("image/");

    return new Response(file.body, {
      headers: {
        "Content-Type": file.contentType,
        "Content-Disposition": isImage ? "inline" : "attachment",
        // Plik pod danym adresem nigdy się nie zmienia.
        "Cache-Control": "private, max-age=604800, immutable",
        // Wgrany plik (np. SVG ze skryptem) nie może działać jako strona aplikacji.
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      },
    });
  } catch (error) {
    console.error("Nie odczytano pliku z magazynu:", error);

    return new Response("Nie udało się odczytać pliku.", { status: 500 });
  }
}
