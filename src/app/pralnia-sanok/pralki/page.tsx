import { requireLaundrySanokUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dayDate, fmtNum, parseDay, r2 } from "@/lib/sanok/data";

import { saveMachineDay } from "../actions";
import { DayNav, Flash, kgInput } from "../ui";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function MachinesPage({ searchParams }: Props) {
  await requireLaundrySanokUser();
  const search = await searchParams;
  const day = parseDay(search.dzien);

  const [machines, days] = await Promise.all([
    prisma.sanokMachine.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.sanokMachineDay.findMany({ where: { date: dayDate(day) }, select: { machineId: true, kg: true, workerName: true } }),
  ]);
  const total = r2(days.reduce((s, d) => s + d.kg, 0));

  return (
    <div>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Pralki</h1>
      <p className="mb-4 text-sm text-muted">Ile kilogramów wyprano w każdej pralce danego dnia. Puste pole i „Zapisz” usuwa wpis.</p>
      <Flash search={search} />
      <DayNav day={day} path="/pralnia-sanok/pralki" />
      {machines.length === 0 ? (
        <p className="card px-5 py-4">Nie ma jeszcze pralek. Administrator dodaje je w Ustawieniach.</p>
      ) : (
        <div className="card max-w-2xl overflow-hidden">
          <table className="w-full">
            <thead className="bg-paper text-left text-sm text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Pralka</th>
                <th className="px-4 py-2 font-medium">Wyprano tego dnia (kg)</th>
              </tr>
            </thead>
            <tbody>
              {machines.map((m) => {
                const d = days.find((x) => x.machineId === m.id);
                return (
                  <tr key={m.id} className="border-t border-line">
                    <td className="px-4 py-2 text-lg font-medium">
                      {m.name}
                      {d ? <span className="block text-xs font-normal text-muted">wpisał(a) {d.workerName}</span> : null}
                    </td>
                    <td className="px-4 py-2">
                      <form action={saveMachineDay} className="flex items-center gap-2">
                        <input type="hidden" name="day" value={day} />
                        <input type="hidden" name="machineId" value={m.id} />
                        <input
                          key={`${m.id}-${day}-${d?.kg ?? ""}`}
                          name="kg"
                          inputMode="decimal"
                          autoComplete="off"
                          defaultValue={d ? String(d.kg).replace(".", ",") : ""}
                          placeholder="kg"
                          className={kgInput}
                          aria-label={`Kilogramy: ${m.name}`}
                        />
                        <button type="submit" className="btn-primary">
                          Zapisz
                        </button>
                      </form>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-line bg-paper font-semibold">
                <td className="px-4 py-2">Razem</td>
                <td className="px-4 py-2">{fmtNum(total)} kg</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
