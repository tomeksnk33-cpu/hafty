import {
  ANCHORS,
  distanceCode,
  layoutLabels,
  logoBox,
  logoPoint,
  placementColor,
  toPixels,
  type PlacementBox,
  type Point,
  type StreetAsset,
} from "@/lib/street/geometry";

export type GraphicPlacement = PlacementBox & {
  logo: StreetAsset;
  distances: { x: number; y: number; logoX: number; logoY: number; text: string }[];
};

/** Grot strzałki linii wymiarowej w punkcie `tip`, skierowany od `from`. */
function arrowHead(from: Point, tip: Point, size: number) {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const corner = (turn: number) =>
    `${tip.x - size * Math.cos(angle + turn)},${tip.y - size * Math.sin(angle + turn)}`;

  return `${tip.x},${tip.y} ${corner(0.4)} ${corner(-0.4)}`;
}

/**
 * Zawartość rysunku: zdjęcie modelu, logo z obrysem i linie wymiarowe. Ta sama
 * w kreatorze i na karcie wykonawcy. `active` przygasza pozostałe logo.
 */
export function PlacementGraphics({
  model,
  placements,
  active,
  showAnchors = false,
  pending,
}: {
  model: StreetAsset;
  placements: GraphicPlacement[];
  active?: number;
  showAnchors?: boolean;
  /** Pierwszy z dwóch klikniętych punktów (w pikselach modelu). */
  pending?: Point | null;
}) {
  const unit = Math.max(model.width, model.height) / 100;
  const layers = placements.map((placement, index) => ({
    placement,
    index,
    box: logoBox(model, placement.logo, placement),
    color: placementColor(index),
    opacity: active === undefined || active === index ? 1 : 0.35,
  }));

  const lines = layers.flatMap(({ placement, index, box, color, opacity }) =>
    placement.distances.map((distance, distanceIndex) => {
      const text = `${distanceCode(index, distanceIndex)} · ${distance.text}`;

      return {
        from: toPixels(model, distance),
        to: logoPoint(box, placement.rotation, { x: distance.logoX, y: distance.logoY }),
        text,
        color,
        opacity,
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

  return (
    <>
      <image href={model.url} width={model.width} height={model.height} />

      {layers.map(({ placement, index, box, color, opacity }) => (
        <g key={index} opacity={opacity} transform={`rotate(${placement.rotation} ${box.cx} ${box.cy})`}>
          <image
            href={placement.logo.url}
            x={box.cx - box.width / 2}
            y={box.cy - box.height / 2}
            width={box.width}
            height={box.height}
            preserveAspectRatio="none"
          />
          {["#ffffff", color].map((stroke, pass) => (
            <rect
              key={stroke}
              x={box.cx - box.width / 2}
              y={box.cy - box.height / 2}
              width={box.width}
              height={box.height}
              fill="none"
              stroke={stroke}
              strokeWidth={unit * (pass === 0 ? 0.5 : 0.25)}
              strokeDasharray={pass === 0 ? undefined : `${unit} ${unit * 0.7}`}
            />
          ))}
        </g>
      ))}

      {/* Linie nad wszystkimi logo, a podpisy nad liniami, żeby nic nie zasłoniło wymiaru. */}
      {lines.map(({ from, to, text, color, opacity }) => {
        const head = Math.min(unit * 1.8, Math.hypot(to.x - from.x, to.y - from.y) / 3);

        return (
          <g key={text.split(" ")[0]} opacity={opacity}>
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#ffffff" strokeWidth={unit * 0.9} />
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={color} strokeWidth={unit * 0.4} />
            <polygon points={arrowHead(to, from, head)} fill={color} />
            <polygon points={arrowHead(from, to, head)} fill={color} />
            <circle cx={from.x} cy={from.y} r={unit * 1.1} fill="none" stroke="#ffffff" strokeWidth={unit * 0.7} />
            <circle cx={from.x} cy={from.y} r={unit * 1.1} fill="none" stroke={color} strokeWidth={unit * 0.35} />
            <circle cx={to.x} cy={to.y} r={unit * 0.6} fill={color} stroke="#ffffff" strokeWidth={unit * 0.2} />
          </g>
        );
      })}

      {lines.map(({ text, color, opacity, width, height }, index) => (
        <g key={text.split(" ")[0]} opacity={opacity}>
          <rect
            x={labels[index].x - width / 2}
            y={labels[index].y - height / 2}
            width={width}
            height={height}
            rx={unit}
            fill={color}
            stroke="#ffffff"
            strokeWidth={unit * 0.3}
          />
          <text
            x={labels[index].x}
            y={labels[index].y}
            dy="0.35em"
            textAnchor="middle"
            fontSize={unit * 2.9}
            fontWeight={700}
            fill="#ffffff"
            fontFamily="Arial, sans-serif"
          >
            {text}
          </text>
        </g>
      ))}

      {layers.map(({ placement, index, box, color }) => (
        <g key={index}>
          {showAnchors && active === index
            ? ANCHORS.map((anchor) => {
                const point = logoPoint(box, placement.rotation, anchor);

                return (
                  <circle
                    key={`${anchor.x}-${anchor.y}`}
                    cx={point.x}
                    cy={point.y}
                    r={unit * 0.7}
                    fill="#ffffff"
                    stroke={color}
                    strokeWidth={unit * 0.3}
                  />
                );
              })
            : null}
        </g>
      ))}

      {pending ? (
        <circle
          cx={pending.x}
          cy={pending.y}
          r={unit * 1.4}
          fill={placementColor(active ?? 0)}
          stroke="#ffffff"
          strokeWidth={unit * 0.5}
        />
      ) : null}
    </>
  );
}
