import "server-only";

import { SanokMeter } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { todayInputValue } from "@/lib/format";
import type { MonthRange } from "@/lib/work-entries";

export const METERS = [
  { key: SanokMeter.GAS, label: "Gaz", unit: "m³", price: "gasPrice" },
  { key: SanokMeter.WATER, label: "Woda", unit: "m³", price: "waterPrice" },
  { key: SanokMeter.POWER, label: "Prąd", unit: "kWh", price: "powerPrice" },
] as const;

export const meterKind = (kind: SanokMeter) => METERS.find((m) => m.key === kind)!;

/** Liczba wpisana z przecinkiem albo kropką ("12,5"); null, gdy to nie liczba ≥ 0. */
export function parseNumber(value: FormDataEntryValue | null): number | null {
  const text = typeof value === "string" ? value.replace(/\s/g, "").replace(",", ".") : "";
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) && n <= 100_000_000 ? n : null;
}

/** Dzień "RRRR-MM-DD" z parametru albo dzisiejszy (czas warszawski). */
export function parseDay(value: string | string[] | undefined | FormDataEntryValue | null): string {
  const raw = typeof value === "string" ? value : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : todayInputValue();
}

/** Kolumna `@db.Date`: północ UTC danego dnia. */
export const dayDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

export const r2 = (n: number) => Math.round(n * 100) / 100;

export const fmtNum = (n: number, digits = 2) =>
  n.toLocaleString("pl-PL", { maximumFractionDigits: digits });

export const fmtZl = (n: number) =>
  n.toLocaleString("pl-PL", { style: "currency", currency: "PLN", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export async function sanokSettings() {
  return (
    (await prisma.sanokSettings.findUnique({ where: { id: 1 } })) ?? {
      id: 1,
      gasPrice: null,
      waterPrice: null,
      powerPrice: null,
    }
  );
}

/**
 * Wszystko do raportu miesiąca: kilogramy klientów, pralek, suma podana ręcznie,
 * zużycie mediów z liczników, wymiany chemii i koszt prania 1 kg.
 *
 * Zużycie licznika w miesiącu = ostatni odczyt w miesiącu − ostatni odczyt przed
 * miesiącem (a bez wcześniejszego: pierwszy odczyt w miesiącu).
 */
export async function monthReport(range: MonthRange) {
  const inMonth = { gte: range.start, lt: range.end };

  const [clients, intakes, machines, machineDays, month, chemicals, changes, settings] = await Promise.all([
    prisma.sanokClient.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.sanokIntake.groupBy({ by: ["clientId"], where: { date: inMonth }, _sum: { kg: true }, _count: true }),
    prisma.sanokMachine.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.sanokMachineLoad.groupBy({ by: ["machineId"], where: { date: inMonth }, _sum: { kg: true }, _count: true }),
    prisma.sanokMonth.findUnique({ where: { month: range.key } }),
    prisma.sanokChemical.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, price: true } }),
    prisma.sanokChemicalChange.groupBy({ by: ["chemicalId"], where: { date: inMonth }, _count: true }),
    sanokSettings(),
  ]);

  const clientRows = clients
    .map((c) => {
      const g = intakes.find((i) => i.clientId === c.id);
      return { name: c.name, kg: r2(g?._sum.kg ?? 0), count: g?._count ?? 0 };
    })
    .filter((c) => c.count > 0);
  const clientsKg = r2(clientRows.reduce((s, c) => s + c.kg, 0));

  const machineRows = machines
    .map((m) => {
      const g = machineDays.find((d) => d.machineId === m.id);
      return { name: m.name, kg: r2(g?._sum.kg ?? 0), loads: g?._count ?? 0 };
    })
    .filter((m) => m.loads > 0);
  const machinesKg = r2(machineRows.reduce((s, m) => s + m.kg, 0));

  // wsady według programu chemicznego
  const [programs, byProgram] = await Promise.all([
    prisma.sanokProgram.findMany({ select: { id: true, name: true } }),
    prisma.sanokMachineLoad.groupBy({ by: ["programId"], where: { date: inMonth }, _sum: { kg: true }, _count: true }),
  ]);
  const programRows = byProgram
    .map((g) => ({
      name: programs.find((p) => p.id === g.programId)?.name ?? "bez programu",
      kg: r2(g._sum.kg ?? 0),
      loads: g._count,
    }))
    .sort((a, b) => b.kg - a.kg);

  // każdy licznik osobno; do kosztu tylko liczniki zaznaczone „do pralni”
  const devices = await prisma.sanokMeterDevice.findMany({
    orderBy: [{ kind: "asc" }, { name: "asc" }],
    select: { id: true, name: true, kind: true, forLaundry: true, active: true },
  });
  const meters = (
    await Promise.all(
      devices.map(async (d) => {
        const [before, first, last] = await Promise.all([
          prisma.sanokMeterReading.findFirst({
            where: { meterId: d.id, date: { lt: range.start } },
            orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          }),
          prisma.sanokMeterReading.findFirst({ where: { meterId: d.id, date: inMonth }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] }),
          prisma.sanokMeterReading.findFirst({ where: { meterId: d.id, date: inMonth }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
        ]);
        const k = meterKind(d.kind);
        const start = before ?? first;
        const used = start && last && last.id !== start.id ? r2(last.value - start.value) : null;
        const price = settings[k.price];
        return {
          key: d.id,
          name: d.name,
          kindLabel: k.label,
          unit: k.unit,
          forLaundry: d.forLaundry,
          hasReadings: !!(before || last),
          start: start ? { value: start.value, date: start.date } : null,
          end: last ? { value: last.value, date: last.date } : null,
          used,
          price,
          cost: d.forLaundry && used !== null && price !== null ? r2(used * price) : null,
        };
      }),
    )
  ).filter((m) => m.hasReadings || devices.find((d) => d.id === m.key)?.active);
  const laundryMeters = meters.filter((m) => m.forLaundry);

  const chemicalRows = chemicals
    .map((c) => {
      const n = changes.find((x) => x.chemicalId === c.id)?._count ?? 0;
      return { name: c.name, count: n, price: c.price, cost: c.price !== null ? r2(n * c.price) : null };
    })
    .filter((c) => c.count > 0);

  // kilogramy do kosztu: suma podana za miesiąc, inaczej z pralek, inaczej z przyjęć
  const washedKg = month?.washedKg ?? null;
  const kgForCost = washedKg ?? (machinesKg > 0 ? machinesKg : clientsKg);
  const kgSource = washedKg !== null ? "podana suma miesiąca" : machinesKg > 0 ? "suma z pralek" : "suma przyjęć od klientów";

  const mediaCost = r2(laundryMeters.reduce((s, m) => s + (m.cost ?? 0), 0));
  const chemicalCost = r2(chemicalRows.reduce((s, c) => s + (c.cost ?? 0), 0));
  const totalCost = r2(mediaCost + chemicalCost);
  const missing = [
    ...laundryMeters.filter((m) => m.used === null).map((m) => `${m.name}: za mało odczytów licznika`),
    ...laundryMeters.filter((m) => m.used !== null && m.price === null).map((m) => `${m.kindLabel}: brak ceny`),
    ...chemicalRows.filter((c) => c.price === null).map((c) => `${c.name}: brak ceny`),
  ];

  return {
    clientRows,
    clientsKg,
    machineRows,
    machinesKg,
    programRows,
    washedKg,
    kgForCost,
    kgSource,
    meters,
    laundryMeters,
    chemicalRows,
    mediaCost,
    chemicalCost,
    totalCost,
    costPerKg: kgForCost > 0 ? r2(totalCost / kgForCost) : null,
    missing,
  };
}
