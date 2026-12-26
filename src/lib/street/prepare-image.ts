import { PHOTO_MAX_BYTES } from "@/lib/uploads";

const MODEL_SIDE = 2000;
const LOGO_SIDE = 1600;

async function loadImage(file: File) {
  const url = URL.createObjectURL(file);

  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("brak wymiarów");
    return image;
  } catch {
    throw new Error("Nie można odczytać tego obrazka. Zapisz go jako PNG albo JPG.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function draw(source: CanvasImageSource, from: DOMRect, scale: number, background?: string) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(from.width * scale));
  canvas.height = Math.max(1, Math.round(from.height * scale));

  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Przeglądarka nie potrafi przygotować obrazka.");

  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }

  context.drawImage(source, from.x, from.y, from.width, from.height, 0, 0, canvas.width, canvas.height);

  return { canvas, context };
}

/**
 * Prostokąt z samym logo, bez pustego marginesu. Odległości mierzy się od
 * krawędzi logo, więc margines w pliku fałszowałby rysunek i proporcje. Tniemy
 * tylko przezroczystość albo — gdy rogi są białe i nieprzezroczyste — biel.
 */
function contentBounds(context: CanvasRenderingContext2D, width: number, height: number) {
  const { data } = context.getImageData(0, 0, width, height);
  const transparent = (i: number) => data[i + 3] < 10;
  const white = (i: number) => data[i] > 246 && data[i + 1] > 246 && data[i + 2] > 246;
  const corners = [0, width - 1, (height - 1) * width, height * width - 1].map((p) => p * 4);

  const isEmpty = corners.some(transparent) ? transparent : corners.every(white) ? white : null;
  if (!isEmpty) return new DOMRect(0, 0, width, height);

  let left = width;
  let top = height;
  let right = -1;
  let bottom = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (isEmpty((y * width + x) * 4)) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }

  if (right < 0) return new DOMRect(0, 0, width, height);

  return new DOMRect(left, top, right - left + 1, bottom - top + 1);
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Nie udało się przygotować obrazka."))), type, quality);
  });
}

/**
 * Przygotowuje obrazek w przeglądarce: model jako JPG na białym tle, logo jako
 * PNG z zachowaną przezroczystością i obciętym marginesem.
 */
export async function prepareImage(kind: "model" | "logo", file: File) {
  const image = await loadImage(file);
  const full = new DOMRect(0, 0, image.naturalWidth, image.naturalHeight);
  const side = kind === "model" ? MODEL_SIDE : LOGO_SIDE;
  const ratio = side / Math.max(full.width, full.height);
  // Wektor można powiększyć bez straty; zwykłych zdjęć nie rozciągamy.
  const scale = file.type === "image/svg+xml" ? ratio : Math.min(1, ratio);

  if (kind === "model") {
    const { canvas } = draw(image, full, scale, "#ffffff");
    const blob = await toBlob(canvas, "image/jpeg", 0.88);

    return { blob, width: canvas.width, height: canvas.height };
  }

  const whole = draw(image, full, scale);
  const bounds = contentBounds(whole.context, whole.canvas.width, whole.canvas.height);
  let { canvas } = draw(whole.canvas, bounds, 1);
  let blob = await toBlob(canvas, "image/png");

  while (blob.size > PHOTO_MAX_BYTES && canvas.width > 200) {
    canvas = draw(canvas, new DOMRect(0, 0, canvas.width, canvas.height), 0.7).canvas;
    blob = await toBlob(canvas, "image/png");
  }

  return { blob, width: canvas.width, height: canvas.height };
}
