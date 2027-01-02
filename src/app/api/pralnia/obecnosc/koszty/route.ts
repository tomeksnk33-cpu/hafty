import { NextResponse } from "next/server";

import { LaundryCatalogKind, LaundryStockKind, LaundryUnit } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { laundryUser } from "@/lib/pralnia/access";

export const dynamic = "force-dynamic";

// Koszt dnia pracy i wartość prania (tylko administrator):
// koszt = godziny każdego pracownika × jego koszt roboczogodziny,
// wartość = wyprane i przyjęte na magazyn paczki danego dnia × cena z cennika klienta
// (w jednostce rozliczenia asortymentu: kg albo sztuki). Liczone według aktualnych stawek i cen.

const DAY = 24 * 3600 * 1000;
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" });
const r2 = (v: number) => Math.round(v * 100) / 100;
const low = (s: string) => s.trim().toLowerCase();

type Day = { day: string; hours: number; cost: number; noRate: string[]; open: number; value: number; packages: number; noPrice: string[] };

export async function GET(request: Request) {
  const { denied } = await laundryUser({ admin: true });
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const from = new Date(params.get("od") ?? "");
  const to = new Date(params.get("do") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 62 * DAY) {
    return NextResponse.json({ error: "Podaj zakres dat." }, { status: 400 });
  }

  const [people, shifts, washed, catalog, prices] = await Promise.all([
    prisma.attendancePerson.findMany({ select: { id: true, name: true, hourlyRate: true } }),
    prisma.attendanceShift.findMany({
      where: { startedAt: { gte: from, lt: to } },
      select: { personId: true, startedAt: true, endedAt: true },
    }),
    prisma.laundryStockMove.findMany({
      where: { kind: LaundryStockKind.WASHED, createdAt: { gte: from, lt: to } },
      select: { clientName: true, itemName: true, unit: true, quantity: true, weightKg: true, areaM2: true, createdAt: true },
    }),
    prisma.laundryCatalogEntry.findMany({ select: { id: true, kind: true, name: true, billKg: true, billM2: true } }),
    prisma.laundryPrice.findMany({ select: { clientId: true, itemId: true, perPiece: true, perKg: true, perM2: true } }),
  ]);

  const person = new Map(people.map((p) => [p.id, p]));
  const clients = new Map(catalog.filter((c) => c.kind === LaundryCatalogKind.CLIENT).map((c) => [low(c.name), c]));
  const items = new Map(catalog.filter((c) => c.kind === LaundryCatalogKind.ITEM).map((c) => [low(c.name), c]));
  const price = new Map(prices.map((p) => [p.clientId + "\u0000" + p.itemId, p]));

  const days = new Map<string, Day>();
  const get = (d: Date) => {
    const key = dayKey.format(d);
    let x = days.get(key);
    if (!x) days.set(key, (x = { day: key, hours: 0, cost: 0, noRate: [], open: 0, value: 0, packages: 0, noPrice: [] }));
    return x;
  };

  for (const s of shifts) {
    const d = get(s.startedAt);
    if (!s.endedAt) { d.open++; continue; }
    const h = (s.endedAt.getTime() - s.startedAt.getTime()) / 3600000;
    d.hours += h;
    const p = person.get(s.personId);
    if (p?.hourlyRate == null) { if (p && !d.noRate.includes(p.name)) d.noRate.push(p.name); }
    else d.cost += h * p.hourlyRate;
  }

  for (const m of washed) {
    const d = get(m.createdAt);
    d.packages++;
    const client = clients.get(low(m.clientName)), item = items.get(low(m.itemName));
    const p = client && item ? price.get(client.id + "\u0000" + item.id) : undefined;
    const m2 = !!item?.billM2, kg = !m2 && !!item?.billKg;
    const rate = m2 ? p?.perM2 : kg ? p?.perKg : p?.perPiece;
    const qty = m2
      ? m.areaM2
      : kg
        ? m.unit === LaundryUnit.KG ? m.quantity : m.unit === LaundryUnit.SZT_KG ? m.weightKg : null
        : m.unit === LaundryUnit.KG ? null : m.quantity;
    const label = `${m.clientName} – ${m.itemName}`;
    if (rate == null || qty == null) { if (!d.noPrice.includes(label)) d.noPrice.push(label); continue; }
    d.value += qty * rate;
  }

  return NextResponse.json({
    rates: Object.fromEntries(people.map((p) => [p.id, p.hourlyRate])),
    days: [...days.values()]
      .sort((a, b) => a.day.localeCompare(b.day))
      .map((d) => ({ ...d, hours: r2(d.hours), cost: r2(d.cost), value: r2(d.value) })),
  });
}
