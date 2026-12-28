"use client";

import { useRef, useState } from "react";

import {
  clamp,
  type GraphicPlacement,
  hitAnchor,
  logoBox,
  logoPoint,
  MAX_DISTANCES,
  toPixels,
  type Point,
  type StreetAsset,
} from "@/lib/street/geometry";

import { PlacementGraphics } from "./placement-graphics";

type Props = {
  model: StreetAsset;
  placements: GraphicPlacement[];
  active: number;
} & (
  | { mode: "place"; onMove: (point: Point) => void }
  | {
      mode: "measure";
      onAdd: (point: Point, anchor: Point) => void;
      onMovePoint: (index: number, point: Point) => void;
    }
);

const round = (value: number) => Math.round(value * 100) / 100;

/** Interaktywny rysunek: przesuwanie logo albo zaznaczanie odległości (punkt na ubraniu + logo). */
export function PlacementCanvas(props: Props) {
  const { model, placements, active, mode } = props;
  const placement = placements[active];
  const box = logoBox(model, placement.logo, placement);
  const unit = Math.max(model.width, model.height) / 100;

  /** Przesunięcie chwytu względem środka logo albo numer przeciąganego punktu. */
  const drag = useRef<{ offset: Point } | { distance: number } | null>(null);
  /** Po zaznaczeniu odległości kursor czeka w polu „cm” — kliknięcie rysunku nie może go zabrać. */
  const keepFocus = useRef(false);
  const [point, setPoint] = useState<Point | null>(null);
  const [anchor, setAnchor] = useState<Point | null>(null);

  function locate(event: React.PointerEvent<SVGSVGElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();

    return {
      x: ((event.clientX - rect.left) / rect.width) * model.width,
      y: ((event.clientY - rect.top) / rect.height) * model.height,
    };
  }

  const toPercent = (pixels: Point): Point => ({
    x: round(clamp((pixels.x / model.width) * 100, 0, 100)),
    y: round(clamp((pixels.y / model.height) * 100, 0, 100)),
  });

  function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    const at = locate(event);

    if (props.mode === "place") {
      const onLogo = hitAnchor(box, placement.rotation, at, unit * 2) !== null;
      const offset = onLogo ? { x: box.cx - at.x, y: box.cy - at.y } : { x: 0, y: 0 };
      drag.current = { offset };
      event.currentTarget.setPointerCapture(event.pointerId);
      if (!onLogo) props.onMove(toPercent(at));
      return;
    }

    const grabbed = placement.distances.findIndex((distance) => {
      const pixels = toPixels(model, distance);
      return Math.hypot(pixels.x - at.x, pixels.y - at.y) < unit * 2.5;
    });

    if (grabbed >= 0 && !point && !anchor) {
      drag.current = { distance: grabbed };
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }

    if (placement.distances.length >= MAX_DISTANCES) return;

    const hit = hitAnchor(box, placement.rotation, at, unit * 1.5);
    const nextPoint = hit ? point : toPercent(at);
    const nextAnchor = hit ?? anchor;

    if (nextPoint && nextAnchor) {
      keepFocus.current = true;
      props.onAdd(nextPoint, nextAnchor);
      setPoint(null);
      setAnchor(null);
    } else {
      setPoint(nextPoint);
      setAnchor(nextAnchor);
    }
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (!drag.current) return;
    const at = locate(event);

    if ("offset" in drag.current && props.mode === "place") {
      props.onMove(toPercent({ x: at.x + drag.current.offset.x, y: at.y + drag.current.offset.y }));
    } else if ("distance" in drag.current && props.mode === "measure") {
      props.onMovePoint(drag.current.distance, toPercent(at));
    }
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Escape") {
      setPoint(null);
      setAnchor(null);
    }

    if (props.mode !== "place") return;

    const step = event.shiftKey ? 2 : 0.25;
    const moves: Record<string, Point> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const move = moves[event.key];
    if (!move) return;

    event.preventDefault();
    props.onMove({
      x: round(clamp(placement.x + move.x, 0, 100)),
      y: round(clamp(placement.y + move.y, 0, 100)),
    });
  }

  const pending = point ? toPixels(model, point) : anchor ? logoPoint(box, placement.rotation, anchor) : null;
  const hint =
    mode === "place"
      ? "Przeciągnij logo albo kliknij miejsce, w którym ma być. Strzałki na klawiaturze przesuwają je dokładnie."
      : point
        ? "2. Teraz kliknij logo — krawędź, róg albo środek, do którego mierzysz."
        : anchor
          ? "2. Teraz kliknij punkt na ubraniu, od którego mierzysz."
          : "1. Kliknij punkt na ubraniu, od którego mierzysz, np. dół rękawa.";

  return (
    <div style={{ maxWidth: `calc(75vh * ${model.width / model.height})` }}>
      <p aria-live="polite" className="mb-2 rounded-lg bg-accent-soft px-3 py-2 text-sm font-medium text-accent">
        {hint}
      </p>
      <svg
        viewBox={`0 0 ${model.width} ${model.height}`}
        tabIndex={0}
        role="application"
        aria-label={`Rysunek: ${model.name}`}
        className={`block h-auto w-full touch-none rounded-lg border border-line bg-white select-none ${
          mode === "place" ? "cursor-move" : "cursor-crosshair"
        }`}
        onPointerDown={onPointerDown}
        onMouseDown={(event) => {
          if (keepFocus.current) event.preventDefault();
          keepFocus.current = false;
        }}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={onKeyDown}
      >
        <PlacementGraphics
          model={model}
          placements={placements}
          active={active}
          showAnchors={mode === "measure"}
          pending={pending}
        />
      </svg>
    </div>
  );
}
