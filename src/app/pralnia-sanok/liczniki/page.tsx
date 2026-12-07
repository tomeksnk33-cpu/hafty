import { MonthNav } from "@/components/month-nav";
import { requireLaundrySanokUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatDate, monthName } from "@/lib/format";
import { fmtNum, meterKind, parseDay } from "@/lib/sanok/data";
import { parseMonth } from "@/lib/work-entries";

import { addMeterReadings, deleteMeterReading, saveMonthKg } from "../actions";
import { DayNav, Flash, kgInput } from "../ui";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function MetersPage({ searchParams }: Props) {
  await requireLaundrySanokUser();
  const search = await searchParams;
  const day = parseDay(search.dzien);
  const range = parseMonth(search.miesiac);

  const [meters, history, month] = await Promise.all([
    prisma.sanokMeterDevice.findMany({
      where: { active: true },
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        kind: true,
        forLaundry: true,
        readings: { orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 1, select: { value: true, date: true } },
      },
    }),
    prisma.sanokMeterReading.findMany({
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 45,
      select: { id: true, value: true, date: true, workerName: true, meter: { select: { name: true, kind: true } } },
    }),
    prisma.sanokMonth.findUnique({ where: { month: range.key } }),
  ]);

  return (
    <div className="grid gap-8">
      <section>
        <h1 className="mb-1 text-2xl font-semibold tracking-tight">Liczniki</h1>
        <p className="mb-4 text-sm text-muted">
          Wpisz stany liczników z danego dnia (można tylko niektóre). Zużycie w miesiącu liczy się z różnicy: ostatni odczyt w miesiącu minus ostatni odczyt przed miesiącem.
        </p>
        <Flash search={search} />
        <DayNav day={day} path="/pralnia-sanok/liczniki" />
        {meters.length === 0 ? (
          <p className="card px-5 py-4">Nie ma jeszcze liczników. Administrator dodaje je w Ustawieniach.</p>
        ) : (
          <form action={addMeterReadings} className="card grid max-w-3xl gap-4 p-5">
            <input type="hidden" name="day" value={day} />
            {meters.map((m) => {
              const k = meterKind(m.kind);
              const last = m.readings[0];
              return (
                <label key={m.id} className="flex flex-col gap-2 border-b border-line pb-4 last:border-b-0 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 sm:border-0 sm:pb-0">
                  <span className="text-lg font-medium sm:w-40">
                    {m.name}
                    <span className={`block text-xs font-normal ${m.forLaundry ? "text-[#15803d]" : "text-muted"}`}>
                      {k.label} · {m.forLaundry ? "do pralni" : "inne prace"}
                    </span>
                  </span>
                  <input name={`m_${m.id}`} inputMode="decimal" autoComplete="off" placeholder={k.unit} className={`${kgInput} sm:w-44`} />
                  <span className="hidden text-muted sm:inline">{k.unit}</span>
                  <span className="text-xs text-muted">
                    {last ? `ostatnio: ${fmtNum(last.value, 3)} ${k.unit} (${formatDate(last.date)})` : "brak odczytów"}
                  </span>
                </label>
              );
            })}
            <div>
              <button type="submit" className="btn-primary h-14 w-full text-lg sm:w-auto">
                Zapisz stany liczników
              </button>
            </div>
          </form>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-xl font-semibold">Łączna ilość wypranych kilogramów w miesiącu</h2>
        <MonthNav range={range} basePath="/pralnia-sanok/liczniki" />
        <form action={saveMonthKg} className="card flex max-w-2xl flex-col gap-3 p-5 sm:flex-row sm:flex-wrap sm:items-center">
          <input type="hidden" name="month" value={range.key} />
          <span className="text-lg font-medium capitalize">
            {monthName(range.month)} {range.year}
          </span>
          <input
            key={`${range.key}-${month?.washedKg ?? ""}`}
            name="kg"
            inputMode="decimal"
            autoComplete="off"
            defaultValue={month?.washedKg != null ? String(month.washedKg).replace(".", ",") : ""}
            placeholder="kg"
            className={`${kgInput} sm:w-44`}
          />
          <span className="hidden text-muted sm:inline">kg</span>
          <button type="submit" className="btn-primary h-14 text-lg">
            Zapisz
          </button>
          {month?.updatedBy ? <span className="text-xs text-muted">wpisał(a) {month.updatedBy}</span> : null}
        </form>
      </section>

      <section>
        <h2 className="mb-3 text-xl font-semibold">Ostatnie odczyty</h2>
        {history.length === 0 ? (
          <p className="text-sm text-muted">Brak odczytów.</p>
        ) : (
          <div className="card max-w-2xl overflow-hidden">
            <table className="w-full text-sm">
              <tbody>
                {history.map((h) => {
                  const m = meterKind(h.meter.kind);
                  return (
                    <tr key={h.id} className="border-t border-line first:border-t-0">
                      <td className="px-4 py-2">{formatDate(h.date)}</td>
                      <td className="px-4 py-2 font-medium">{h.meter.name}</td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        {fmtNum(h.value, 3)} {m.unit}
                      </td>
                      <td className="px-4 py-2 text-muted">{h.workerName}</td>
                      <td className="px-4 py-2 text-right">
                        <form action={deleteMeterReading}>
                          <input type="hidden" name="id" value={h.id} />
                          <input type="hidden" name="day" value={day} />
                          <button type="submit" className="btn-danger h-11 px-4">
                            Usuń
                          </button>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
