import { requireLaundrySanokUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dayDate, fmtNum, parseDay, r2 } from "@/lib/sanok/data";

import { addClient, addIntake, deleteIntake } from "../actions";
import { DayNav, Flash, kgInput } from "../ui";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function IntakePage({ searchParams }: Props) {
  await requireLaundrySanokUser();
  const search = await searchParams;
  const day = parseDay(search.dzien);

  const [clients, entries] = await Promise.all([
    prisma.sanokClient.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.sanokIntake.findMany({
      where: { date: dayDate(day) },
      orderBy: { createdAt: "desc" },
      select: { id: true, kg: true, workerName: true, createdAt: true, clientId: true, client: { select: { name: true } } },
    }),
  ]);
  const sumOf = (clientId: string) => r2(entries.filter((e) => e.clientId === clientId).reduce((s, e) => s + e.kg, 0));
  const total = r2(entries.reduce((s, e) => s + e.kg, 0));

  return (
    <div>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Przyjęcie prania</h1>
      <p className="mb-4 text-sm text-muted">Wpisz, ile kilogramów prania przyjęto od klienta, i naciśnij „Zapisz”.</p>
      <Flash search={search} />
      <DayNav day={day} path="/pralnia-sanok/przyjecie" />

      <form action={addClient} className="mb-6 flex flex-wrap items-center gap-2">
        <input type="hidden" name="day" value={day} />
        <input name="name" required maxLength={120} placeholder="Nazwa nowego klienta" className="input w-72" aria-label="Nazwa nowego klienta" />
        <button type="submit" className="btn-secondary">
          + Dodaj klienta
        </button>
      </form>

      {clients.length === 0 ? (
        <p className="card px-5 py-4">Nie ma jeszcze klientów. Dodaj pierwszego klienta powyżej.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="card overflow-hidden">
            <table className="w-full">
              <thead className="bg-paper text-left text-sm text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Klient</th>
                  <th className="px-4 py-2 text-right font-medium">Tego dnia</th>
                  <th className="px-4 py-2 font-medium">Przyjęto (kg)</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id} className="border-t border-line">
                    <td className="px-4 py-2 text-lg font-medium">{c.name}</td>
                    <td className="px-4 py-2 text-right whitespace-nowrap text-muted">
                      {sumOf(c.id) ? `${fmtNum(sumOf(c.id))} kg` : ""}
                    </td>
                    <td className="px-4 py-2">
                      <form action={addIntake} className="flex items-center gap-2">
                        <input type="hidden" name="day" value={day} />
                        <input type="hidden" name="clientId" value={c.id} />
                        <input name="kg" inputMode="decimal" autoComplete="off" placeholder="kg" className={kgInput} aria-label={`Kilogramy: ${c.name}`} />
                        <button type="submit" className="btn-primary">
                          Zapisz
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card p-4">
            <h2 className="mb-2 font-semibold">Wpisy tego dnia · razem {fmtNum(total)} kg</h2>
            {entries.length === 0 ? (
              <p className="text-sm text-muted">Brak wpisów.</p>
            ) : (
              <ul className="divide-y divide-line">
                {entries.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{e.client.name}</span> · {fmtNum(e.kg)} kg
                      <span className="block text-xs text-muted">
                        {e.createdAt.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Warsaw" })} · {e.workerName}
                      </span>
                    </span>
                    <form action={deleteIntake}>
                      <input type="hidden" name="id" value={e.id} />
                      <input type="hidden" name="day" value={day} />
                      <button type="submit" className="btn-danger px-3 py-1">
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
