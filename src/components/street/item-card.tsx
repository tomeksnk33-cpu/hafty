import type { StreetItem } from "@/lib/street/data";
import { anchorName, distanceCode, formatCm, placementColor } from "@/lib/street/geometry";

import { AssetImage } from "./asset-image";
import { PlacementGraphics } from "./placement-graphics";

/** Karta dla wykonawcy: rysunek z wymiarami i te same wymiary w tabelach. */
export function ItemCard({ item, actions }: { item: StreetItem; actions?: React.ReactNode }) {
  const { model, placements } = item;

  return (
    <article className="card p-4 sm:p-6 print:break-inside-avoid print:border-0 print:p-0 print:[print-color-adjust:exact]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{model.name}</h2>
        {actions}
      </div>

      <div className="grid gap-6 md:grid-cols-[3fr_2fr] print:grid-cols-[3fr_2fr]">
        <div>
          <svg
            viewBox={`0 0 ${model.width} ${model.height}`}
            role="img"
            aria-label={`${model.name} — umiejscowienie logo z odległościami`}
            className="block h-auto w-full rounded-lg border border-line bg-white"
            style={{ maxWidth: `calc(80vh * ${model.width / model.height})` }}
          >
            <PlacementGraphics
              model={model}
              placements={placements.map((placement) => ({
                ...placement,
                distances: placement.distances.map((distance) => ({ ...distance, text: formatCm(distance.cm) })),
              }))}
            />
          </svg>
        </div>

        <div className="space-y-6">
          {placements.map((placement, index) => (
            <section key={placement.id} className="print:break-inside-avoid">
              <div className="mb-3 flex items-center gap-3">
                <span
                  className="flex size-8 shrink-0 items-center justify-center rounded-full font-bold text-white"
                  style={{ backgroundColor: placementColor(index) }}
                >
                  {index + 1}
                </span>
                <span className="block w-16 shrink-0 overflow-hidden rounded-lg">
                  <AssetImage kind="logo" asset={placement.logo} />
                </span>
                <h3 className="min-w-0 font-semibold break-words">{placement.logo.name}</h3>
              </div>

              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-muted">
                    <th className="py-1 font-medium">Rozmiar ubrania</th>
                    <th className="py-1 font-medium">Logo (szer. × wys.)</th>
                  </tr>
                </thead>
                <tbody>
                  {placement.sizes.map((size, sizeIndex) => (
                    <tr key={sizeIndex} className="border-b border-line">
                      <td className="py-1.5">{size.size ?? "Wszystkie"}</td>
                      <td className="py-1.5 font-semibold">
                        {formatCm(size.widthCm)} × {formatCm(size.heightCm)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <p className="mt-4 text-sm font-medium text-muted">Odległości</p>
              <ul className="text-sm">
                {placement.distances.map((distance, distanceIndex) => (
                  <li key={distanceIndex} className="flex gap-2 border-b border-line py-1.5">
                    <strong style={{ color: placementColor(index) }}>{distanceCode(index, distanceIndex)}</strong>
                    <span>
                      <strong>{formatCm(distance.cm)}</strong> od {distance.label ?? "zaznaczonego punktu"} do{" "}
                      {anchorName({ x: distance.logoX, y: distance.logoY })}
                    </span>
                  </li>
                ))}
              </ul>

              {placement.rotation !== 0 ? (
                <p className="mt-3 text-sm">
                  Obrót logo: <strong>{Math.abs(placement.rotation)}°</strong> w{" "}
                  {placement.rotation > 0 ? "prawo" : "lewo"}
                </p>
              ) : null}
              {placement.notes ? <p className="mt-3 text-sm whitespace-pre-line">Uwagi: {placement.notes}</p> : null}
            </section>
          ))}
        </div>
      </div>
    </article>
  );
}
