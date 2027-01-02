import { NextResponse } from "next/server";

import { prisma } from "@/lib/db";
import { laundryUser } from "@/lib/pralnia/access";

export const dynamic = "force-dynamic";

/**
 * Wszystkie dostawy z tras zakończonych między `od` a `do` (ISO), do kalendarza
 * klientów i podsumowania miesiąca. Dla administratora i kierownika pralni
 * (bez cen — ceny zwraca osobno /api/pralnia/cennik, tylko administratorowi).
 */
export async function GET(request: Request) {
  const { denied } = await laundryUser({ manager: true });
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const from = new Date(params.get("od") ?? "");
  const to = new Date(params.get("do") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) {
    return NextResponse.json({ error: "Podaj zakres dat." }, { status: 400 });
  }
  if (to.getTime() - from.getTime() > 62 * 24 * 3600 * 1000) {
    return NextResponse.json({ error: "Zakres może mieć najwyżej dwa miesiące." }, { status: 400 });
  }

  const routes = await prisma.laundryRoute.findMany({
    where: { finishedAt: { gte: from, lt: to } },
    orderBy: { finishedAt: "asc" },
    select: {
      id: true,
      finishedAt: true,
      workerName: true,
      entries: {
        orderBy: { position: "asc" },
        select: { clientName: true, itemName: true, quantity: true, unit: true, weightKg: true, areaM2: true },
      },
    },
  });

  return NextResponse.json(
    routes.flatMap((r) =>
      r.entries.map((e) => ({
        routeId: r.id,
        date: r.finishedAt,
        worker: r.workerName,
        client: e.clientName,
        item: e.itemName,
        qty: e.quantity,
        unit: e.unit === "KG" ? "kg" : e.unit === "SZT_KG" ? "szt_kg" : "szt",
        ...(e.unit === "SZT_KG" ? { kg: e.weightKg ?? 0 } : {}),
        ...(e.areaM2 ? { m2: e.areaM2 } : {}),
      })),
    ),
  );
}
