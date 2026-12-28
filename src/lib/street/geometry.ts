/**
 * Geometria wizualizacji STREET AUTONOMY — wspólna dla kreatora i karty
 * wykonawcy, żeby obie rysowały dokładnie to samo. Liczymy w pikselach obrazka
 * modelu (viewBox SVG), a zapisujemy procenty.
 */

export type StreetAsset = { id: string; name: string; url: string; width: number; height: number };

export type PlacementBox = { x: number; y: number; widthPct: number; rotation: number };

export type Point = { x: number; y: number };

type Size = { width: number; height: number };

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function toPixels(model: Size, point: Point): Point {
  return { x: (point.x / 100) * model.width, y: (point.y / 100) * model.height };
}

export function logoBox(model: Size, logo: Size, placement: PlacementBox) {
  const width = (placement.widthPct / 100) * model.width;
  const center = toPixels(model, placement);

  return { cx: center.x, cy: center.y, width, height: (width * logo.height) / logo.width };
}

type Box = ReturnType<typeof logoBox>;

/** Punkt logo (0–1 w obu osiach) w pikselach modelu, z uwzględnieniem obrotu. */
export function logoPoint(box: Box, rotation: number, point: Point): Point {
  const angle = (rotation * Math.PI) / 180;
  const dx = (point.x - 0.5) * box.width;
  const dy = (point.y - 0.5) * box.height;

  return {
    x: box.cx + dx * Math.cos(angle) - dy * Math.sin(angle),
    y: box.cy + dx * Math.sin(angle) + dy * Math.cos(angle),
  };
}

/** Odwrotność `logoPoint`: gdzie na logo (0–1) wypada punkt obrazka. */
export function toLogoSpace(box: Box, rotation: number, point: Point): Point {
  const angle = (-rotation * Math.PI) / 180;
  const dx = point.x - box.cx;
  const dy = point.y - box.cy;

  return {
    x: (dx * Math.cos(angle) - dy * Math.sin(angle)) / box.width + 0.5,
    y: (dx * Math.sin(angle) + dy * Math.cos(angle)) / box.height + 0.5,
  };
}

/** Punkty zaczepienia: rogi, środki krawędzi i środek logo. */
export const ANCHORS: Point[] = [0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => ({ x, y })));

/** Czy kliknięto logo (z zapasem `margin` w pikselach) i w który punkt zaczepienia. */
export function hitAnchor(box: Box, rotation: number, point: Point, margin: number): Point | null {
  const local = toLogoSpace(box, rotation, point);
  const marginX = margin / box.width;
  const marginY = margin / box.height;

  if (local.x < -marginX || local.x > 1 + marginX || local.y < -marginY || local.y > 1 + marginY) {
    return null;
  }

  const distance = (anchor: Point) =>
    ((anchor.x - local.x) * box.width) ** 2 + ((anchor.y - local.y) * box.height) ** 2;

  return ANCHORS.reduce((best, anchor) => (distance(anchor) < distance(best) ? anchor : best));
}

const ANCHOR_NAMES = [
  ["lewego górnego rogu logo", "górnej krawędzi logo", "prawego górnego rogu logo"],
  ["lewej krawędzi logo", "środka logo", "prawej krawędzi logo"],
  ["lewego dolnego rogu logo", "dolnej krawędzi logo", "prawego dolnego rogu logo"],
];

/** Dopełniacz, do zdania „od … do …”. */
export function anchorName(point: Point) {
  return ANCHOR_NAMES[Math.round(point.y * 2)][Math.round(point.x * 2)];
}

/** Oznaczenie punktu na rysunku i w tabeli: 1A, 1B, 2A… */
export function distanceCode(placementIndex: number, distanceIndex: number) {
  return `${placementIndex + 1}${String.fromCharCode(65 + distanceIndex)}`;
}

const COLORS = ["#c2183a", "#1f5fa8", "#15803d", "#7c3aed", "#b45309", "#0f766e"];

export function placementColor(index: number) {
  return COLORS[index % COLORS.length];
}

export function formatCm(value: number) {
  return `${value.toLocaleString("pl-PL", { maximumFractionDigits: 2 })} cm`;
}

/** „5”, „5,5”, „5.5” → liczba; puste, zero i błędne → null. */
export function parseCm(value: string) {
  const text = value.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;

  const number = Number(text);
  return number > 0 && number <= MAX_CM ? number : null;
}

export const MAX_CM = 300;
export const MAX_PLACEMENTS = 10;
export const MAX_DISTANCES = 12;
export const MAX_SIZES = 20;

type Rect = { x: number; y: number; width: number; height: number };

const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

function boundsOf(points: Point[], margin: number): Rect {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.min(...xs) - margin;
  const y = Math.min(...ys) - margin;

  return { x, y, width: Math.max(...xs) + margin - x, height: Math.max(...ys) + margin - y };
}

type Line = { from: Point; to: Point };

/**
 * Miejsca na podpisy linii wymiarowych: obok linii, tak żeby nie zasłaniały
 * żadnego logo, cudzych linii ani innych podpisów i mieściły się w rysunku.
 */
export function layoutLabels(
  model: Size,
  logos: { box: Box; rotation: number }[],
  lines: (Line & { width: number; height: number })[],
  gap: number,
): Point[] {
  const occupied = logos.map(({ box, rotation }) =>
    boundsOf([ANCHORS[0], ANCHORS[2], ANCHORS[6], ANCHORS[8]].map((corner) => logoPoint(box, rotation, corner)), 0),
  );
  // Linie jako ciąg małych prostokątów — wystarcza do oceny, czy podpis na nich leży.
  const beads = lines.map(({ from, to }) =>
    Array.from({ length: 21 }, (_, i) =>
      boundsOf([{ x: from.x + ((to.x - from.x) * i) / 20, y: from.y + ((to.y - from.y) * i) / 20 }], gap / 2),
    ),
  );
  const placed: Rect[] = [];

  return lines.map(({ from, to, width, height }) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const normal = { x: (to.y - from.y) / length, y: -(to.x - from.x) / length };
    const offset = gap + (Math.abs(normal.x) * width + Math.abs(normal.y) * height) / 2;
    let best = { cost: Infinity, rect: { x: 0, y: 0, width, height } };

    for (const [rank, t] of [0.5, 0.35, 0.65, 0.2, 0.8, 0.05, 0.95].entries()) {
      for (const side of [1, -1]) {
        const x = from.x + (to.x - from.x) * t + side * normal.x * offset - width / 2;
        const y = from.y + (to.y - from.y) * t + side * normal.y * offset - height / 2;
        const rect = {
          x: clamp(x, 0, Math.max(0, model.width - width)),
          y: clamp(y, 0, Math.max(0, model.height - height)),
          width,
          height,
        };
        const covered = [...occupied, ...placed, ...beads.flat()].reduce((sum, other) => sum + overlap(rect, other), 0);
        // `rank` rozstrzyga remisy na korzyść środka linii.
        const cost = covered + (rank * width * height) / 1000;

        if (cost < best.cost) best = { cost, rect };
      }
    }

    placed.push(best.rect);
    return { x: best.rect.x + width / 2, y: best.rect.y + height / 2 };
  });
}

export type GraphicPlacement = PlacementBox & {
  logo: StreetAsset;
  distances: { x: number; y: number; logoX: number; logoY: number; text: string }[];
};

/** Grot strzałki linii wymiarowej w punkcie `tip`, skierowany od `from`. */
function arrowHead(from: Point, tip: Point, size: number): Point[] {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const corner = (turn: number) => ({
    x: tip.x - size * Math.cos(angle + turn),
    y: tip.y - size * Math.sin(angle + turn),
  });

  return [tip, corner(0.4), corner(-0.4)];
}

/**
 * Cały rysunek w pikselach modelu: położenie logo, linie wymiarowe i podpisy.
 * Na ekranie rysuje go SVG, w zleceniu produkcyjnym PDF — z tych samych liczb.
 */
export function layoutDrawing(model: Size, placements: GraphicPlacement[]) {
  const unit = Math.max(model.width, model.height) / 100;
  const layers = placements.map((placement, index) => ({
    placement,
    index,
    box: logoBox(model, placement.logo, placement),
    color: placementColor(index),
  }));

  const lines = layers.flatMap(({ placement, index, box, color }) =>
    placement.distances.map((distance, distanceIndex) => {
      const text = `${distanceCode(index, distanceIndex)} · ${distance.text}`;
      const from = toPixels(model, distance);
      const to = logoPoint(box, placement.rotation, { x: distance.logoX, y: distance.logoY });
      const head = Math.min(unit * 1.8, Math.hypot(to.x - from.x, to.y - from.y) / 3);

      return {
        index,
        from,
        to,
        text,
        color,
        heads: [arrowHead(to, from, head), arrowHead(from, to, head)],
        width: unit * (text.length * 1.65 + 2),
        height: unit * 4.2,
      };
    }),
  );
  const labels = layoutLabels(
    model,
    layers.map(({ box, placement }) => ({ box, rotation: placement.rotation })),
    lines,
    unit,
  );

  return { unit, layers, lines: lines.map((line, index) => ({ ...line, label: labels[index] })) };
}
