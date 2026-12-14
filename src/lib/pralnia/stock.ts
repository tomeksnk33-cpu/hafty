import "server-only";

import { LaundryStockKind, LaundryUnit } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";

export const unitOut = (unit: LaundryUnit) =>
  unit === LaundryUnit.KG ? "kg" : unit === LaundryUnit.SZT_KG ? "szt_kg" : "szt";

export const unitIn = (unit: "szt" | "kg" | "szt_kg" | undefined) =>
  unit === "kg" ? LaundryUnit.KG : unit === "szt_kg" ? LaundryUnit.SZT_KG : LaundryUnit.SZT;

const r2 = (n: number) => Math.round(n * 100) / 100;

export type StockRow = { client: string; item: string; unit: "szt" | "kg" | "szt_kg"; qty: number; kg: number; parts?: number[] };

type PartCols = { part1: number | null; part2: number | null; part3: number | null };

/**
 * Podział na rozmiary (pościel: poszwy duże/małe; prześcieradła: małe/duże/frotte; ręczniki: małe/duże/stopki).
 * Wejście: `parts` albo stare `big`/`small` (wpisy czekające na urządzeniach). null = bez podziału.
 */
export function partsIn(e: { parts?: number[]; big?: number; small?: number }): number[] | null {
  if (e.parts && e.parts.length >= 2) return e.parts.slice(0, 3);
  if (e.big !== undefined && e.small !== undefined) return [e.big, e.small];
  return null;
}
export const partsCols = (p: number[] | null, sign = 1): PartCols => ({
  part1: p ? sign * p[0] : null,
  part2: p ? sign * p[1] : null,
  part3: p && p.length > 2 ? sign * p[2] : null,
});
export const partsOut = (m: PartCols): { parts?: number[] } =>
  m.part1 !== null && m.part2 !== null ? { parts: [m.part1, m.part2, ...(m.part3 !== null ? [m.part3] : [])] } : {};

/** Stan magazynu czystego prania: klient + asortyment + jednostka, bez zerowych pozycji. */
export async function currentStock(where: { clientName?: string; itemName?: string; unit?: LaundryUnit } = {}) {
  const groups = await prisma.laundryStockMove.groupBy({
    by: ["clientName", "itemName", "unit"],
    where,
    _sum: { quantity: true, weightKg: true, part1: true, part2: true, part3: true },
  });

  return groups
    .map(
      (g): StockRow => ({
        client: g.clientName,
        item: g.itemName,
        unit: unitOut(g.unit),
        qty: r2(g._sum.quantity ?? 0),
        kg: r2(g._sum.weightKg ?? 0),
        // podział na rozmiary (pościel, prześcieradła, ręczniki)
        ...(g._sum.part1 || g._sum.part2 || g._sum.part3
          ? partsOut({ part1: g._sum.part1 ?? 0, part2: g._sum.part2 ?? 0, part3: g._sum.part3 })
          : {}),
      }),
    )
    .filter((s) => s.qty !== 0 || s.kg !== 0)
    .sort((a, b) => a.client.localeCompare(b.client, "pl") || a.item.localeCompare(b.item, "pl"));
}

export type StockPackage = {
  no: number | null;
  client: string;
  item: string;
  unit: "szt" | "kg" | "szt_kg";
  qty: number;
  kg: number;
  parts?: number[];
  worker: string;
  date: Date;
};

/**
 * Paczki w magazynie: przyjęcia wypranego prania od ostatniego wydania danej pozycji
 * (kierowca zabiera zawsze cały stan), tylko dla pozycji, których stan jest dodatni.
 */
export async function stockPackages(stock?: StockRow[]): Promise<StockPackage[]> {
  const rows = (stock ?? (await currentStock())).filter((s) => s.qty > 0 || s.kg > 0);
  if (!rows.length) return [];
  const key = (c: string, i: string, u: string) => c + "\u0000" + i + "\u0000" + u;
  const open = new Set(rows.map((s) => key(s.client, s.item, s.unit)));
  const clients = [...new Set(rows.map((s) => s.client))];

  const delivered = await prisma.laundryStockMove.groupBy({
    by: ["clientName", "itemName", "unit"],
    where: { kind: LaundryStockKind.DELIVERED, clientName: { in: clients } },
    _max: { createdAt: true },
  });
  const since = new Map(delivered.map((d) => [key(d.clientName, d.itemName, unitOut(d.unit)), d._max.createdAt]));

  const washed = await prisma.laundryStockMove.findMany({
    where: { kind: LaundryStockKind.WASHED, clientName: { in: clients } },
    orderBy: [{ createdAt: "asc" }, { packageNo: "asc" }],
    select: {
      packageNo: true,
      clientName: true,
      itemName: true,
      unit: true,
      quantity: true,
      weightKg: true,
      part1: true,
      part2: true,
      part3: true,
      workerName: true,
      createdAt: true,
    },
  });

  return washed
    .filter((m) => {
      const k = key(m.clientName, m.itemName, unitOut(m.unit));
      const after = since.get(k);
      return open.has(k) && (!after || m.createdAt > after);
    })
    .map((m) => ({
      no: m.packageNo,
      client: m.clientName,
      item: m.itemName,
      unit: unitOut(m.unit),
      qty: m.quantity,
      kg: m.weightKg ?? 0,
      ...partsOut(m),
      worker: m.workerName,
      date: m.createdAt,
    }));
}
