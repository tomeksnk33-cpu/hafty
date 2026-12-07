import { requireLaundrySanokUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { plural } from "@/lib/format";
import { dayDate, fmtNum, parseDay, r2 } from "@/lib/sanok/data";

import { addMachineLoad, deleteMachineLoad } from "../actions";
import { DayNav, Flash, kgInput } from "../ui";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const time = (d: Date) => d.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Warsaw" });

export default async function MachinesPage({ searchParams }: Props) {
  await requireLaundrySanokUser();
  const search = await searchParams;
  const day = parseDay(search.dzien);

  const [machines, programs, loads] = await Promise.all([
    prisma.sanokMachine.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.sanokProgram.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.sanokMachineLoad.findMany({
      where: { date: dayDate(day) },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        machineId: true,
        kg: true,
        workerName: true,
        createdAt: true,
        machine: { select: { name: true } },
        program: { select: { name: true } },
      },
    }),
  ]);
  const total = r2(loads.reduce((s, l) => s + l.kg, 0));
  const ofMachine = (id: string) => loads.filter((l) => l.machineId === id);

  return (
    <div>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Pralki</h1>
      <p className="mb-4 text-sm text-muted">
        Po każdym wsadzie wpisz kilogramy i wybierz program chemiczny, potem „Zapisz wsad”. Godzina zapisze się sama.
      </p>
      <Flash search={search} />
      <DayNav day={day} path="/pralnia-sanok/pralki" />
      {machines.length === 0 ? (
        <p className="card px-5 py-4">Nie ma jeszcze pralek. Administrator dodaje je w Ustawieniach.</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <div className="card overflow-hidden">
            <table className="w-full">
              <thead className="bg-paper text-left text-sm text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Pralka</th>
                  <th className="px-4 py-2 font-medium">Nowy wsad</th>
                </tr>
              </thead>
              <tbody>
                {machines.map((m) => {
                  const list = ofMachine(m.id);
                  const kg = r2(list.reduce((s, l) => s + l.kg, 0));
                  return (
                    <tr key={m.id} className="border-t border-line">
                      <td className="px-4 py-3 align-top text-lg font-medium">
                        {m.name}
                        <span className="block text-xs font-normal text-muted">
                          {list.length ? `${list.length} ${plural(list.length, "wsad", "wsady", "wsadów")} · ${fmtNum(kg)} kg` : "brak wsadów"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <form action={addMachineLoad} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="day" value={day} />
                          <input type="hidden" name="machineId" value={m.id} />
                          <input name="kg" inputMode="decimal" autoComplete="off" placeholder="kg" className={kgInput} aria-label={`Kilogramy: ${m.name}`} />
                          <select name="programId" defaultValue="" className="input w-auto text-lg" aria-label={`Program: ${m.name}`}>
                            <option value="">— program —</option>
                            {programs.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                          <button type="submit" className="btn-primary">
                            Zapisz wsad
                          </button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="card p-4">
            <h2 className="mb-2 font-semibold">Wsady tego dnia · razem {fmtNum(total)} kg</h2>
            {loads.length === 0 ? (
              <p className="text-sm text-muted">Brak wsadów.</p>
            ) : (
              <ul className="divide-y divide-line">
                {loads.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      <span className="font-medium">{time(l.createdAt)}</span> · {l.machine.name} · {fmtNum(l.kg)} kg
                      <span className="block text-xs text-muted">
                        {l.program ? l.program.name : "bez programu"} · {l.workerName}
                      </span>
                    </span>
                    <form action={deleteMachineLoad}>
                      <input type="hidden" name="id" value={l.id} />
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
