import "server-only";

import { LaundryStockKind, LaundryUnit } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";

export const unitOut = (unit: LaundryUnit) =>
  unit === LaundryUnit.KG ? "kg" : unit === LaundryUnit.SZT_KG ? "szt_kg" : "szt";

export const unitIn = (unit: "szt" | "kg" | "szt_kg" | undefined) =>
  unit === "kg" ? LaundryUnit.KG : unit === "szt_kg" ? LaundryUnit.SZT_KG : LaundryUnit.SZT;

const r2 = (n: number) => Math.round(n * 100) / 100;

export type StockRow = { client: string; item: string; unit: "szt" | "kg" | "szt_kg"; qty: number; kg: number; big?: number; small?: number };

/** Stan magazynu czystego prania: klient + asortyment + jednostka, bez zerowych pozycji. */
export async function currentStock(where: { clientName?: string; itemName?: string; unit?: LaundryUnit } = {}) {
  const groups = await prisma.laundryStockMove.groupBy({
    by: ["clientName", "itemName", "unit"],
    where,
    _sum: { quantity: true, weightKg: true, coversBig: true, coversSmall: true },
  });

  return groups
    .map(
      (g): StockRow => ({
        client: g.clientName,
        item: g.itemName,
        unit: unitOut(g.unit),
        qty: r2(g._sum.quantity ?? 0),
        kg: r2(g._sum.weightKg ?? 0),
        // pościel z podziałem na poszwy duże i małe
        ...(g._sum.coversBig || g._sum.coversSmall ? { big: g._sum.coversBig ?? 0, small: g._sum.coversSmall ?? 0 } : {}),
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
  big?: number;
  small?: number;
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
      coversBig: true,
      coversSmall: true,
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
      ...(m.coversBig !== null && m.coversSmall !== null ? { big: m.coversBig, small: m.coversSmall } : {}),
      worker: m.workerName,
      date: m.createdAt,
    }));
}
