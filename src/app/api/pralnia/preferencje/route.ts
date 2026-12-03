import { NextResponse } from "next/server";
import { z } from "zod";

import { prisma } from "@/lib/db";
import { laundryUser } from "@/lib/pralnia/access";

// Ustawienia stanowiska (pedał, drukarka etykiet, zapis od razu) zapisane na koncie
// zalogowanego pracownika. Odczyt zwraca /api/pralnia/katalog (user.prefs).
// Kopia leży też w przeglądarce i w programie pomocniczym na komputerze (/kiosk).

const schema = z.object({
  at: z.number().int().nonnegative(),
  ptt: z.boolean().optional(),
  pttKey: z.object({ code: z.string().max(40), key: z.string().max(40) }).nullable().optional(),
  autoSave: z.boolean().optional(),
  autoLabel: z.boolean().optional(),
  repeat: z.boolean().optional(),
  labelPrinter: z.string().max(200).optional(),
});

export async function PUT(request: Request) {
  const { user, denied } = await laundryUser();
  if (denied) return denied;

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {}
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Nieprawidłowe dane." }, { status: 400 });

  await prisma.user.update({ where: { id: user.id }, data: { laundryPrefs: parsed.data } });
  return NextResponse.json({ ok: true });
}
