import { NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/db";
import { laundryUser } from "@/lib/pralnia/access";

// Pracownicy na liście obecności pralni. Dodaje i zmienia kierownik pralni albo administrator.

async function readJson(request: Request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

const name = z.string().trim().min(1, "Podaj imię i nazwisko.").max(100);

export async function POST(request: Request) {
  const { denied } = await laundryUser({ manager: true });
  if (denied) return denied;

  const parsed = z.object({ name }).safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Nieprawidłowe dane." }, { status: 400 });
  return NextResponse.json(await prisma.attendancePerson.create({ data: { name: parsed.data.name } }), { status: 201 });
}

/** Zmiana imienia albo ukrycie pracownika (active: false) — godziny zostają. */
export async function PUT(request: Request) {
  const { denied } = await laundryUser({ manager: true });
  if (denied) return denied;

  const parsed = z.object({ id: z.string().min(1), name: name.optional(), active: z.boolean().optional() }).safeParse(await readJson(request));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Nieprawidłowe dane." }, { status: 400 });
  const { id, ...data } = parsed.data;
  const found = await prisma.attendancePerson.findUnique({ where: { id }, select: { id: true } });
  if (!found) return NextResponse.json({ error: "Nie ma takiego pracownika." }, { status: 404 });
  return NextResponse.json(await prisma.attendancePerson.update({ where: { id }, data }));
}
