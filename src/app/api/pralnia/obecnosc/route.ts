import { NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/db";
import { laundryUser } from "@/lib/pralnia/access";

export const dynamic = "force-dynamic";

// Lista obecności w Pralni Brzozów (zakładka „Obecność”). Te same tabele co dawna
// aplikacja „Lista Obecności Brzozów” (AttendancePerson / AttendanceShift).
// Godziny wpisuje pracownik pralni (nie sam kierowca) albo kierownik; usuwa kierownik.

async function readJson(request: Request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

const DAY = 24 * 3600 * 1000;

/** Osoby z listy i godziny pracy rozpoczęte między `od` a `do` (ISO). Zakres dłuższy niż 2 dni: kierownik. */
export async function GET(request: Request) {
  const { user, denied } = await laundryUser();
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const from = new Date(params.get("od") ?? "");
  const to = new Date(params.get("do") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 62 * DAY) {
    return NextResponse.json({ error: "Podaj zakres dat." }, { status: 400 });
  }
  if (to.getTime() - from.getTime() > 2 * DAY && !user.canManageLaundry) {
    return NextResponse.json({ error: "Podsumowanie miesiąca widzi kierownik pralni." }, { status: 403 });
  }

  const [people, shifts] = await Promise.all([
    prisma.attendancePerson.findMany({
      orderBy: [{ active: "desc" }, { name: "asc" }],
      select: { id: true, name: true, active: true },
    }),
    prisma.attendanceShift.findMany({
      where: { startedAt: { gte: from, lt: to } },
      orderBy: { startedAt: "asc" },
      select: { id: true, personId: true, startedAt: true, endedAt: true },
    }),
  ]);
  return NextResponse.json({ people, shifts });
}

const saveSchema = z.object({
  id: z.string().min(1).optional(),
  personId: z.string().min(1),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
});

/** Zapis godzin rozpoczęcia i zakończenia pracy (nowy wpis albo poprawka). */
export async function PUT(request: Request) {
  const { user, denied } = await laundryUser();
  if (denied) return denied;
  if (!user.canStockLaundry && !user.canManageLaundry) {
    return NextResponse.json({ error: "Godziny pracy wpisuje pracownik pralni albo kierownik." }, { status: 403 });
  }

  const parsed = saveSchema.safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  const { id, personId } = parsed.data;
  const startedAt = new Date(parsed.data.startedAt);
  const endedAt = parsed.data.endedAt ? new Date(parsed.data.endedAt) : null;
  if (endedAt && endedAt <= startedAt) {
    return NextResponse.json({ error: "Zakończenie musi być po rozpoczęciu." }, { status: 400 });
  }
  if (endedAt && endedAt.getTime() - startedAt.getTime() > DAY) {
    return NextResponse.json({ error: "Praca nie może trwać dłużej niż dobę." }, { status: 400 });
  }

  const person = await prisma.attendancePerson.findUnique({ where: { id: personId }, select: { id: true } });
  if (!person) return NextResponse.json({ error: "Nie ma takiego pracownika." }, { status: 404 });

  if (id) {
    const found = await prisma.attendanceShift.findUnique({ where: { id }, select: { personId: true } });
    if (!found || found.personId !== personId) return NextResponse.json({ error: "Nie ma takiego wpisu." }, { status: 404 });
    return NextResponse.json(await prisma.attendanceShift.update({ where: { id }, data: { startedAt, endedAt, edited: true } }));
  }
  const shift = await prisma.attendanceShift.create({ data: { personId, startedAt, endedAt, edited: true } });
  return NextResponse.json(shift, { status: 201 });
}

/** Usunięcie wpisu godzin. Kierownik pralni albo administrator. */
export async function DELETE(request: Request) {
  const { denied } = await laundryUser({ manager: true });
  if (denied) return denied;

  const id = new URL(request.url).searchParams.get("id") ?? "";
  const { count } = await prisma.attendanceShift.deleteMany({ where: { id } });
  if (!count) return NextResponse.json({ error: "Tego wpisu już nie ma." }, { status: 404 });
  return NextResponse.json({ deleted: true });
}
