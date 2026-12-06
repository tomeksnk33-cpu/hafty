import { MonthNav } from "@/components/month-nav";
import { requireLaundrySanokUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatDate, monthName } from "@/lib/format";
import { METERS, fmtNum, parseDay } from "@/lib/sanok/data";
import { parseMonth } from "@/lib/work-entries";

import { addMeterReadings, deleteMeterReading, saveMonthKg } from "../actions";
import { DayNav, Flash, kgInput } from "../ui";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const FIELD = { GAS: "gas", WATER: "water", POWER: "power" } as const;

export default async function MetersPage({ searchParams }: Props) {
  await requireLaundrySanokUser();
  const search = await searchParams;
  const day = parseDay(search.dzien);
  const range = parseMonth(search.miesiac);

  const [last, history, month] = await Promise.all([
    Promise.all(
      METERS.map((m) =>
        prisma.sanokMeterReading.findFirst({ where: { meter: m.key }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
      ),
    ),
    prisma.sanokMeterReading.findMany({ orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 45 }),
    prisma.sanokMonth.findUnique({ where: { month: range.key } }),
  ]);
  const meterOf = (key: string) => METERS.find((m) => m.key === key)!;

  return (
    <div className="grid gap-8">
      <section>
        <h1 className="mb-1 text-2xl font-semibold tracking-tight">Liczniki</h1>
        <p className="mb-4 text-sm text-muted">
          Wpisz stany liczników z danego dnia (można tylko niektóre). Zużycie w miesiącu liczy się z różnicy: ostatni odczyt w miesiącu minus ostatni odczyt przed miesiącem.
        </p>
        <Flash search={search} />
        <DayNav day={day} path="/pralnia-sanok/liczniki" />
        <form action={addMeterReadings} className="card grid max-w-2xl gap-4 p-5">
          <input type="hidden" name="day" value={day} />
          {METERS.map((m, i) => (
            <label key={m.key} className="flex flex-wrap items-center gap-3">
              <span className="w-24 text-lg font-medium">{m.label}</span>
              <input name={FIELD[m.key]} inputMode="decimal" autoComplete="off" placeholder={m.unit} className={`${kgInput} w-44`} />
              <span className="text-muted">{m.unit}</span>
              <span className="text-xs text-muted">
                {last[i] ? `ostatnio: ${fmtNum(last[i].value, 3)} ${m.unit} (${formatDate(last[i].date)})` : "brak odczytów"}
              </span>
            </label>
          ))}
          <div>
            <button type="submit" className="btn-primary">
              Zapisz stany liczników
            </button>
          </div>
        </form>
      </section>

      <section>
        <h2 className="mb-3 text-xl font-semibold">Łączna ilość wypranych kilogramów w miesiącu</h2>
        <MonthNav range={range} basePath="/pralnia-sanok/liczniki" />
        <form action={saveMonthKg} className="card flex max-w-2xl flex-wrap items-center gap-3 p-5">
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
            className={`${kgInput} w-44`}
          />
          <span className="text-muted">kg</span>
          <button type="submit" className="btn-primary">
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
                  const m = meterOf(h.meter);
                  return (
                    <tr key={h.id} className="border-t border-line first:border-t-0">
                      <td className="px-4 py-2">{formatDate(h.date)}</td>
                      <td className="px-4 py-2 font-medium">{m.label}</td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        {fmtNum(h.value, 3)} {m.unit}
                      </td>
                      <td className="px-4 py-2 text-muted">{h.workerName}</td>
                      <td className="px-4 py-2 text-right">
                        <form action={deleteMeterReading}>
                          <input type="hidden" name="id" value={h.id} />
                          <input type="hidden" name="day" value={day} />
                          <button type="submit" className="btn-danger px-3 py-1">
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
