import {
  ANCHORS,
  layoutDrawing,
  logoPoint,
  placementColor,
  type GraphicPlacement,
  type Point,
  type StreetAsset,
} from "@/lib/street/geometry";

const toPoints = (points: Point[]) => points.map((point) => `${point.x},${point.y}`).join(" ");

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
  const drawing = layoutDrawing(model, placements);
  const { unit } = drawing;
  const fade = (index: number) => (active === undefined || active === index ? 1 : 0.35);
  const layers = drawing.layers.map((layer) => ({ ...layer, opacity: fade(layer.index) }));
  const lines = drawing.lines.map((line) => ({ ...line, opacity: fade(line.index) }));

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
      {lines.map(({ from, to, text, color, opacity, heads }) => {
        return (
          <g key={text.split(" ")[0]} opacity={opacity}>
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="#ffffff" strokeWidth={unit * 0.9} />
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={color} strokeWidth={unit * 0.4} />
            {heads.map((head, index) => (
              <polygon key={index} points={toPoints(head)} fill={color} />
            ))}
            <circle cx={from.x} cy={from.y} r={unit * 1.1} fill="none" stroke="#ffffff" strokeWidth={unit * 0.7} />
            <circle cx={from.x} cy={from.y} r={unit * 1.1} fill="none" stroke={color} strokeWidth={unit * 0.35} />
            <circle cx={to.x} cy={to.y} r={unit * 0.6} fill={color} stroke="#ffffff" strokeWidth={unit * 0.2} />
          </g>
        );
      })}

      {lines.map(({ text, color, opacity, width, height, label }) => (
        <g key={text.split(" ")[0]} opacity={opacity}>
          <rect
            x={label.x - width / 2}
            y={label.y - height / 2}
            width={width}
            height={height}
            rx={unit}
            fill={color}
            stroke="#ffffff"
            strokeWidth={unit * 0.3}
          />
          <text
            x={label.x}
            y={label.y}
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
