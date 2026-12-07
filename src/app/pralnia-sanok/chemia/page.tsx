import { requireLaundrySanokUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { parseDay } from "@/lib/sanok/data";

import { addChemicalChange, deleteChemicalChange } from "../actions";
import { DayNav, Flash, tile, tileBtn } from "../ui";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function ChemicalsPage({ searchParams }: Props) {
  await requireLaundrySanokUser();
  const search = await searchParams;
  const day = parseDay(search.dzien);

  const [chemicals, history] = await Promise.all([
    prisma.sanokChemical.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, changes: { orderBy: { date: "desc" }, take: 1, select: { date: true } } },
    }),
    prisma.sanokChemicalChange.findMany({
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 40,
      select: { id: true, date: true, workerName: true, chemical: { select: { name: true } } },
    }),
  ]);

  return (
    <div>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Środki chemiczne</h1>
      <p className="mb-4 text-sm text-muted">Po wymianie opakowania środka naciśnij „Wymieniono” przy tym środku. Wybrany dzień zapisze się jako data wymiany.</p>
      <Flash search={search} />
      <DayNav day={day} path="/pralnia-sanok/chemia" />
      {chemicals.length === 0 ? (
        <p className="card px-5 py-4">Nie ma jeszcze środków chemicznych. Administrator dodaje je w Ustawieniach.</p>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {chemicals.map((c) => (
              <form key={c.id} action={addChemicalChange} className={tile}>
                <input type="hidden" name="day" value={day} />
                <input type="hidden" name="chemicalId" value={c.id} />
                <span className="text-xl font-semibold">{c.name}</span>
                <span className="text-sm text-muted">Ostatnia wymiana: {c.changes[0] ? formatDate(c.changes[0].date) : "—"}</span>
                <button type="submit" className={`${tileBtn} sm:w-full`}>
                  Wymieniono
                </button>
              </form>
            ))}
          </div>
          <div className="card p-4">
            <h2 className="mb-2 font-semibold">Ostatnie wymiany</h2>
            {history.length === 0 ? (
              <p className="text-sm text-muted">Brak.</p>
            ) : (
              <ul className="divide-y divide-line">
                {history.map((h) => (
                  <li key={h.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{h.chemical.name}</span>
                      <span className="block text-xs text-muted">
                        {formatDate(h.date)} · {h.workerName}
                      </span>
                    </span>
                    <form action={deleteChemicalChange}>
                      <input type="hidden" name="id" value={h.id} />
                      <input type="hidden" name="day" value={day} />
                      <button type="submit" className="btn-danger h-11 px-4">
                        Usuń
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
