import { requireLaundrySanokUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dayDate, fmtNum, parseDay, r2 } from "@/lib/sanok/data";

import { addClient, addIntake, deleteIntake } from "../actions";
import { DayNav, Flash, kgInput, tile, tileBtn } from "../ui";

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

      <form action={addClient} className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input type="hidden" name="day" value={day} />
        <input name="name" required maxLength={120} placeholder="Nazwa nowego klienta" className="input h-12 sm:w-72" aria-label="Nazwa nowego klienta" />
        <button type="submit" className="btn-secondary h-12">
          + Dodaj klienta
        </button>
      </form>

      {clients.length === 0 ? (
        <p className="card px-5 py-4">Nie ma jeszcze klientów. Dodaj pierwszego klienta powyżej.</p>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {clients.map((c) => (
              <form key={c.id} action={addIntake} className={tile}>
                <input type="hidden" name="day" value={day} />
                <input type="hidden" name="clientId" value={c.id} />
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xl font-semibold">{c.name}</span>
                  {sumOf(c.id) ? <span className="text-sm whitespace-nowrap text-muted">dziś {fmtNum(sumOf(c.id))} kg</span> : null}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input name="kg" inputMode="decimal" autoComplete="off" placeholder="kg" className={kgInput} aria-label={`Kilogramy: ${c.name}`} />
                  <button type="submit" className={tileBtn}>
                    Zapisz
                  </button>
                </div>
              </form>
            ))}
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
