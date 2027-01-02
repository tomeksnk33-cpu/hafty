import "server-only";

import { LaundryStockKind, LaundryUnit } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";

export const unitOut = (unit: LaundryUnit) =>
  unit === LaundryUnit.KG ? "kg" : unit === LaundryUnit.SZT_KG ? "szt_kg" : "szt";

export const unitIn = (unit: "szt" | "kg" | "szt_kg" | undefined) =>
  unit === "kg" ? LaundryUnit.KG : unit === "szt_kg" ? LaundryUnit.SZT_KG : LaundryUnit.SZT;

const r2 = (n: number) => Math.round(n * 100) / 100;

const dayMonth = new Intl.DateTimeFormat("pl-PL", { timeZone: "Europe/Warsaw", day: "2-digit", month: "2-digit" });

/** Numer paczki do pokazania: „12-31/12” (numer w miesiącu-dzień/miesiąc), a dla starszych paczek sam numer. */
export function packageName(no: number | null, monthNo: number | null, at: Date) {
  if (no === null) return null;
  if (monthNo === null) return String(no);
  return `${monthNo}-${dayMonth.format(at).replace(".", "/")}`;
}

/** Nazwy paczek po numerach (mail z trasą, komunikaty). */
export async function packageNames(nos: number[]) {
  if (!nos.length) return new Map<number, string>();
  const rows = await prisma.laundryStockMove.findMany({
    where: { kind: LaundryStockKind.WASHED, packageNo: { in: nos } },
    select: { packageNo: true, monthNo: true, createdAt: true },
  });
  return new Map(rows.map((r) => [r.packageNo!, packageName(r.packageNo, r.monthNo, r.createdAt)!]));
}

export type StockRow = { client: string; item: string; unit: "szt" | "kg" | "szt_kg"; qty: number; kg: number; parts?: number[]; m2?: number };

type PartCols = { part1: number | null; part2: number | null; part3: number | null; part4: number | null; part5: number | null };
const PART_KEYS = ["part1", "part2", "part3", "part4", "part5"] as const;

/**
 * Podział na rozmiary (pościel: poszwy duże/małe; prześcieradła: małe/duże/frotte; ręczniki: małe/duże/stopki).
 * Wejście: `parts` albo stare `big`/`small` (wpisy czekające na urządzeniach). null = bez podziału.
 */
export function partsIn(e: { parts?: number[]; big?: number; small?: number }): number[] | null {
  if (e.parts && e.parts.length >= 2) return e.parts.slice(0, 5);
  if (e.big !== undefined && e.small !== undefined) return [e.big, e.small];
  return null;
}
export const partsCols = (p: number[] | null, sign = 1): PartCols =>
  Object.fromEntries(PART_KEYS.map((k, i) => [k, p && i < p.length ? sign * p[i] : null])) as PartCols;
/** Liczby w rozmiarach do ostatniej zapisanej kolumny (brakujące w środku = 0). */
export function partsOut(m: PartCols): { parts?: number[] } {
  const vals = PART_KEYS.map((k) => m[k]);
  let n = vals.length;
  while (n > 0 && vals[n - 1] === null) n--;
  return n >= 2 ? { parts: vals.slice(0, n).map((v) => v ?? 0) } : {};
}

/** Wymiary i m² (asortyment rozliczany w m²), tylko gdy zapisane. */
export const sizeOut = (m: { lengthCm: number | null; widthCm: number | null; areaM2: number | null }) =>
  m.areaM2 !== null ? { len: m.lengthCm ?? undefined, wid: m.widthCm ?? undefined, m2: m.areaM2 } : {};

/** Stan magazynu czystego prania: klient + asortyment + jednostka, bez zerowych pozycji. */
export async function currentStock(where: { clientName?: string; itemName?: string; unit?: LaundryUnit } = {}) {
  const groups = await prisma.laundryStockMove.groupBy({
    by: ["clientName", "itemName", "unit"],
    where,
    _sum: { quantity: true, weightKg: true, areaM2: true, part1: true, part2: true, part3: true, part4: true, part5: true },
  });

  return groups
    .map(
      (g): StockRow => ({
        client: g.clientName,
        item: g.itemName,
        unit: unitOut(g.unit),
        qty: r2(g._sum.quantity ?? 0),
        kg: r2(g._sum.weightKg ?? 0),
        ...(g._sum.areaM2 ? { m2: r2(g._sum.areaM2) } : {}),
        // podział na rozmiary (pościel, prześcieradła, ręczniki)
        ...(PART_KEYS.some((k) => g._sum[k]) ? partsOut(g._sum) : {}),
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
  len?: number;
  wid?: number;
  m2?: number;
  worker: string;
  date: Date;
};

/**
 * Paczki w magazynie, tylko dla pozycji, których stan jest dodatni: przyjęcia wypranego prania
 * bez wydania tej paczki (kierowca zaznacza paczki) i po ostatnim starym wydaniu całego stanu pozycji.
 */
export async function stockPackages(stock?: StockRow[]): Promise<StockPackage[]> {
  const rows = (stock ?? (await currentStock())).filter((s) => s.qty > 0 || s.kg > 0);
  if (!rows.length) return [];
  const key = (c: string, i: string, u: string) => c + "\u0000" + i + "\u0000" + u;
  const open = new Set(rows.map((s) => key(s.client, s.item, s.unit)));
  const clients = [...new Set(rows.map((s) => s.client))];

  const delivered = await prisma.laundryStockMove.groupBy({
    by: ["clientName", "itemName", "unit"],
    where: { kind: LaundryStockKind.DELIVERED, clientName: { in: clients }, fromPackageNo: null },
    _max: { createdAt: true },
  });
  const since = new Map(delivered.map((d) => [key(d.clientName, d.itemName, unitOut(d.unit)), d._max.createdAt]));
  const taken = new Set(
    (
      await prisma.laundryStockMove.findMany({
        where: { kind: LaundryStockKind.DELIVERED, clientName: { in: clients }, fromPackageNo: { not: null } },
        select: { fromPackageNo: true },
      })
    ).map((m) => m.fromPackageNo),
  );

  const washed = await prisma.laundryStockMove.findMany({
    where: { kind: LaundryStockKind.WASHED, clientName: { in: clients } },
    orderBy: [{ createdAt: "asc" }, { packageNo: "asc" }],
    select: {
      packageNo: true,
      monthNo: true,
      clientName: true,
      itemName: true,
      unit: true,
      quantity: true,
      weightKg: true,
      lengthCm: true,
      widthCm: true,
      areaM2: true,
      part1: true,
      part2: true,
      part3: true,
      part4: true,
      part5: true,
      workerName: true,
      createdAt: true,
    },
  });

  return washed
    .filter((m) => {
      const k = key(m.clientName, m.itemName, unitOut(m.unit));
      const after = since.get(k);
      return open.has(k) && (!after || m.createdAt > after) && !(m.packageNo !== null && taken.has(m.packageNo));
    })
    .map((m) => ({
      no: m.packageNo,
      nr: packageName(m.packageNo, m.monthNo, m.createdAt),
      mno: m.monthNo,
      client: m.clientName,
      item: m.itemName,
      unit: unitOut(m.unit),
      qty: m.quantity,
      kg: m.weightKg ?? 0,
      ...partsOut(m),
      ...sizeOut(m),
      worker: m.workerName,
      date: m.createdAt,
    }));
}
