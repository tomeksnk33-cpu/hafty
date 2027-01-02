import { NextResponse } from "next/server";
import { z } from "zod";

import { LaundryStockKind, LaundryUnit } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { DELETE_PASSWORD, laundryUser } from "@/lib/pralnia/access";
import { currentStock, packageName, partsCols, partsIn, partsOut, sizeOut, stockPackages, unitIn, unitOut } from "@/lib/pralnia/stock";

export const dynamic = "force-dynamic";

// Magazyn czystego prania. Pracownik pralni wpisuje, co wyprał (partia
// z telefonu/ekranu dotykowego), kierowca zabiera pranie trasą (/api/pralnia/trasy),
// kierownik może poprawić stan pozycji.

const r2 = (n: number) => Math.round(n * 100) / 100;

const lineSchema = z.object({
  client: z.string().trim().min(1).max(120),
  item: z.string().trim().min(1).max(120),
  qty: z.number().finite().positive().max(100_000),
  unit: z.enum(["szt", "kg", "szt_kg"]).optional(),
  kg: z.number().finite().nonnegative().max(100_000).optional(),
  /** Podział na rozmiary (2–3 liczby, qty = ich suma); `big`/`small` = stary zapis pościeli. */
  parts: z.array(z.number().int().nonnegative().max(100_000)).min(2).max(5).optional(),
  big: z.number().int().nonnegative().max(100_000).optional(),
  small: z.number().int().nonnegative().max(100_000).optional(),
  /** Asortyment rozliczany w m²: długość i szerokość jednej sztuki w cm. */
  len: z.number().finite().positive().max(100_000).optional(),
  wid: z.number().finite().positive().max(100_000).optional(),
});

const batchSchema = z.object({
  /** Id partii nadane przez urządzenie: ponowne wysłanie nie dubluje wpisów. */
  id: z.string().trim().min(1).max(64),
  entries: z.array(lineSchema).min(1).max(2000),
});

const correctionSchema = z.object({
  client: z.string().trim().min(1).max(120),
  item: z.string().trim().min(1).max(120),
  unit: z.enum(["szt", "kg", "szt_kg"]),
  /** Nowy stan (nie różnica). */
  qty: z.number().finite().min(0).max(100_000),
  kg: z.number().finite().min(0).max(100_000).optional(),
});

async function readJson(request: Request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/** Stan magazynu i ostatnie przyjęcia. Dla każdego pracownika pralni. */
export async function GET() {
  const { denied } = await laundryUser();
  if (denied) return denied;

  const stock = await currentStock();
  const [packages, recent] = await Promise.all([
    stockPackages(stock),
    prisma.laundryStockMove.findMany({
      where: { kind: { in: [LaundryStockKind.WASHED, LaundryStockKind.CORRECTION] } },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: {
        id: true,
        kind: true,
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
        packageNo: true,
        monthNo: true,
        workerName: true,
        createdAt: true,
      },
    }),
  ]);

  return NextResponse.json({
    stock,
    packages,
    recent: recent.map((m) => ({
      id: m.id,
      no: m.packageNo,
      nr: packageName(m.packageNo, m.monthNo, m.createdAt),
      mno: m.monthNo,
      kind: m.kind === LaundryStockKind.CORRECTION ? "korekta" : "wyprane",
      client: m.clientName,
      item: m.itemName,
      unit: unitOut(m.unit),
      qty: m.quantity,
      kg: m.weightKg ?? 0,
      ...partsOut(m),
      ...sizeOut(m),
      worker: m.workerName,
      date: m.createdAt,
    })),
  });
}

/** Partia wypranego prania na magazyn. Pracownik pralni i kierownik — kierowca tylko zabiera trasą. */
export async function POST(request: Request) {
  const { user, denied } = await laundryUser();
  if (denied) return denied;
  if (!user.canStockLaundry) {
    return NextResponse.json({ error: "Kierowca nie wpisuje prania na magazyn, tylko zabiera je na trasę." }, { status: 403 });
  }

  const parsed = batchSchema.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  const { id, entries } = parsed.data;

  // ta sama partia wysłana drugi raz (zerwane połączenie) — już zapisana
  const done = await prisma.laundryStockMove.findMany({
    where: { batchId: id },
    orderBy: { packageNo: "asc" },
    select: { packageNo: true, monthNo: true, createdAt: true },
  });
  if (done.length) {
    return NextResponse.json({ saved: true, duplicate: true, packages: done.map((m) => m.packageNo), labels: done.map(labelOut) });
  }

  // jednostka z asortymentu na serwerze, gdy pozycja nadal istnieje
  const items = await prisma.laundryCatalogEntry.findMany({
    where: { kind: "ITEM" },
    select: { name: true, unit: true, billM2: true },
  });
  const units = new Map(items.map((i) => [i.name.toLowerCase(), i.unit]));
  const m2Items = new Set(items.filter((i) => i.billM2).map((i) => i.name.toLowerCase()));
  const noSize = entries.find((e) => m2Items.has(e.item.toLowerCase()) && (!e.len || !e.wid));
  if (noSize) return NextResponse.json({ error: `${noSize.item}: podaj długość i szerokość w cm.` }, { status: 400 });

  // kolejne numery paczek (jedna paczka = jeden wpis), w kolejności wpisów
  const numbers = (
    await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('"LaundryPackageNo"') AS n FROM generate_series(1, ${entries.length}::int)`
  )
    .map((r) => Number(r.n))
    .sort((a, b) => a - b);

  // numer w miesiącu: od 1 z początkiem każdego miesiąca (czas polski); blokada, żeby dwie partie naraz nie dostały tych samych
  const at = new Date();
  const worker = { name: user.name, id: user.id };
  const monthNos = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(470001)`;
    const [{ m }] = await tx.$queryRaw<{ m: number }[]>`
      SELECT COALESCE(MAX("monthNo"), 0)::int AS m FROM "LaundryStockMove"
      WHERE kind = 'WASHED' AND "monthNo" IS NOT NULL
        AND "createdAt" >= ((date_trunc('month', now() AT TIME ZONE 'Europe/Warsaw') AT TIME ZONE 'Europe/Warsaw') AT TIME ZONE 'UTC')`;
    const list = entries.map((_, i) => m + i + 1);
    await tx.laundryStockMove.createMany({ data: rows(list) });
    return list;
  });

  return NextResponse.json(
    { saved: true, packages: numbers, labels: numbers.map((no, i) => labelOut({ packageNo: no, monthNo: monthNos[i], createdAt: at })) },
    { status: 201 },
  );

  function rows(monthNos: number[]) {
    return entries.map((e, i) => {
      let unit = units.get(e.item.toLowerCase()) ?? unitIn(e.unit);
      if (unit === LaundryUnit.SZT_KG && e.kg === undefined) unit = unitIn(e.unit === "szt_kg" ? "szt" : e.unit);
      // m² = sztuki × długość × szerokość (cm)
      const sized = e.len && e.wid && unit !== LaundryUnit.KG ? { len: Math.round(e.len), wid: Math.round(e.wid) } : null;
      return {
        kind: LaundryStockKind.WASHED,
        clientName: e.client,
        itemName: e.item,
        unit,
        quantity: unit === LaundryUnit.KG ? r2(e.qty) : Math.round(e.qty),
        weightKg: unit === LaundryUnit.SZT_KG ? r2(e.kg ?? 0) : null,
        ...partsCols(unit === LaundryUnit.SZT_KG ? partsIn(e) : null),
        lengthCm: sized?.len ?? null,
        widthCm: sized?.wid ?? null,
        areaM2: sized ? r2((Math.round(e.qty) * sized.len * sized.wid) / 10000) : null,
        packageNo: numbers[i],
        monthNo: monthNos[i],
        createdAt: at,
        workerName: worker.name,
        userId: worker.id,
        batchId: id,
      };
    });
  }
}

const labelOut = (m: { packageNo: number | null; monthNo: number | null; createdAt: Date }) => ({
  no: m.packageNo,
  mno: m.monthNo,
  nr: packageName(m.packageNo, m.monthNo, m.createdAt),
  at: m.createdAt,
});

/** Korekta stanu jednej pozycji (np. pomyłka, zgubione). Kierownik pralni albo administrator. */
export async function PATCH(request: Request) {
  const { user, denied } = await laundryUser({ manager: true });
  if (denied) return denied;

  const parsed = correctionSchema.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  const { client, item, qty, kg } = parsed.data;
  const unit = unitIn(parsed.data.unit);

  const [now] = await currentStock({ clientName: client, itemName: item, unit });
  const dq = r2((unit === LaundryUnit.KG ? r2(qty) : Math.round(qty)) - (now?.qty ?? 0));
  const dkg = unit === LaundryUnit.SZT_KG ? r2(r2(kg ?? 0) - (now?.kg ?? 0)) : 0;
  if (dq === 0 && dkg === 0) return NextResponse.json({ saved: true });

  await prisma.laundryStockMove.create({
    data: {
      kind: LaundryStockKind.CORRECTION,
      clientName: client,
      itemName: item,
      unit,
      quantity: dq,
      weightKg: unit === LaundryUnit.SZT_KG ? dkg : null,
      workerName: user.name,
      userId: user.id,
    },
  });

  return NextResponse.json({ saved: true });
}

const moveSchema = z.object({
  no: z.number().int().positive(),
  client: z.string().trim().min(1).max(120),
});

/**
 * Przeniesienie paczki do innego klienta (pomyłka przy przyjęciu). Numer paczki zostaje,
 * stan magazynu przelicza się sam. Tylko administrator; paczki już wydanej trasą nie przenosi się.
 */
export async function PUT(request: Request) {
  const { denied } = await laundryUser({ admin: true });
  if (denied) return denied;

  const parsed = moveSchema.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  const { no, client } = parsed.data;

  const target = await prisma.laundryCatalogEntry.findFirst({
    where: { kind: "CLIENT", name: { equals: client, mode: "insensitive" } },
    select: { name: true },
  });
  if (!target) return NextResponse.json({ error: `Nie ma klienta „${client}”.` }, { status: 404 });

  const pkg = await prisma.laundryStockMove.findFirst({
    where: { kind: LaundryStockKind.WASHED, packageNo: no },
    select: { id: true, clientName: true, monthNo: true, createdAt: true },
  });
  if (!pkg) return NextResponse.json({ error: `Nie ma paczki nr ${no}.` }, { status: 404 });
  const taken = await prisma.laundryStockMove.count({ where: { fromPackageNo: no } });
  if (taken > 0) {
    const nr = packageName(no, pkg.monthNo, pkg.createdAt);
    return NextResponse.json({ error: `Paczka nr ${nr} jest już wydana trasą. Popraw trasę albo stan magazynu.` }, { status: 409 });
  }

  await prisma.laundryStockMove.update({ where: { id: pkg.id }, data: { clientName: target.name } });
  return NextResponse.json({ moved: true, from: pkg.clientName, client: target.name });
}

/**
 * Usunięcie jednego wpisu przyjęcia na magazyn (albo korekty), np. pomyłkowego.
 * Stan magazynu przelicza się sam. Tylko administrator, z hasłem jak przy trasach.
 * Wydań trasą nie usuwa się tutaj — znikają razem z usuniętą trasą.
 */
export async function DELETE(request: Request) {
  const { denied } = await laundryUser({ admin: true });
  if (denied) return denied;

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Brak id wpisu." }, { status: 400 });
  if (request.headers.get("x-haslo-usuniecia") !== DELETE_PASSWORD) {
    return NextResponse.json({ error: "Złe hasło. Wpis nie został usunięty." }, { status: 403 });
  }

  const { count } = await prisma.laundryStockMove.deleteMany({
    where: { id, kind: { in: [LaundryStockKind.WASHED, LaundryStockKind.CORRECTION] } },
  });
  if (count === 0) return NextResponse.json({ error: "Tego wpisu już nie ma." }, { status: 404 });

  return NextResponse.json({ deleted: true });
}
