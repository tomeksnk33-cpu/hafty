import { MonthNav } from "@/components/month-nav";
import { requireLaundrySanokUser } from "@/lib/auth";
import { formatDate, monthName, plural } from "@/lib/format";
import { fmtNum, fmtZl, monthReport } from "@/lib/sanok/data";
import { parseMonth } from "@/lib/work-entries";

import { PrintButton } from "./print-button";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const th = "px-3 py-2 text-left font-medium print:px-2 print:py-1";
const td = "px-3 py-2 print:px-2 print:py-1";

export default async function ReportPage({ searchParams }: Props) {
  const user = await requireLaundrySanokUser();
  const range = parseMonth((await searchParams).miesiac);
  const r = await monthReport(range);
  const title = `${monthName(range.month)} ${range.year}`;

  return (
    <div className="grid gap-6 print:gap-4 print:text-[11pt]">
      <div className="print:hidden">
        <MonthNav range={range} basePath="/pralnia-sanok/raport" />
        <PrintButton />
      </div>

      <h1 className="text-2xl font-semibold tracking-tight">
        Pralnia Sanok – raport za <span className="capitalize">{title}</span>
      </h1>

      <section>
        <h2 className="mb-2 text-lg font-semibold">Wyprane kilogramy klientów</h2>
        {r.clientRows.length === 0 ? (
          <p className="text-muted">W tym miesiącu nie przyjęto prania.</p>
        ) : (
          <table className="card w-full max-w-2xl border-collapse overflow-hidden print:border-0">
            <thead className="bg-paper text-sm text-muted print:bg-transparent print:text-black">
              <tr className="border-b border-line">
                <th className={th}>Klient</th>
                <th className={`${th} text-right`}>Przyjęć</th>
                <th className={`${th} text-right`}>Kilogramy</th>
              </tr>
            </thead>
            <tbody>
              {r.clientRows.map((c) => (
                <tr key={c.name} className="border-b border-line">
                  <td className={`${td} font-medium`}>{c.name}</td>
                  <td className={`${td} text-right`}>{c.count}</td>
                  <td className={`${td} text-right font-semibold whitespace-nowrap`}>{fmtNum(c.kg)} kg</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td className={td}>Razem</td>
                <td className={td} />
                <td className={`${td} text-right whitespace-nowrap`}>{fmtNum(r.clientsKg)} kg</td>
              </tr>
            </tfoot>
          </table>
        )}
      </section>

      <section className="grid gap-6 md:grid-cols-2 print:grid-cols-2">
        <div>
          <h2 className="mb-2 text-lg font-semibold">Wyprane kilogramy</h2>
          <table className="w-full text-sm">
            <tbody>
              <tr className="border-b border-line">
                <td className={td}>Suma miesiąca (podana)</td>
                <td className={`${td} text-right`}>{r.washedKg !== null ? `${fmtNum(r.washedKg)} kg` : "—"}</td>
              </tr>
              {r.machineRows.map((m) => (
                <tr key={m.name} className="border-b border-line">
                  <td className={td}>
                    {m.name} <span className="text-muted">({m.loads} {plural(m.loads, "wsad", "wsady", "wsadów")})</span>
                  </td>
                  <td className={`${td} text-right`}>{fmtNum(m.kg)} kg</td>
                </tr>
              ))}
              <tr className="border-b border-line">
                <td className={td}>Razem z pralek</td>
                <td className={`${td} text-right`}>{fmtNum(r.machinesKg)} kg</td>
              </tr>
              <tr>
                <td className={td}>Przyjęte od klientów</td>
                <td className={`${td} text-right`}>{fmtNum(r.clientsKg)} kg</td>
              </tr>
            </tbody>
          </table>

          {r.programRows.length ? (
            <>
              <h2 className="mt-4 mb-2 text-lg font-semibold">Programy chemiczne</h2>
              <table className="w-full text-sm">
                <tbody>
                  {r.programRows.map((p) => (
                    <tr key={p.name} className="border-b border-line">
                      <td className={td}>{p.name}</td>
                      <td className={`${td} text-right`}>
                        {p.loads} {plural(p.loads, "wsad", "wsady", "wsadów")}
                      </td>
                      <td className={`${td} text-right`}>{fmtNum(p.kg)} kg</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
        </div>

        <div>
          <h2 className="mb-2 text-lg font-semibold">Liczniki</h2>
          {r.meters.length === 0 ? <p className="text-sm text-muted">Brak liczników.</p> : null}
          <table className="w-full text-sm">
            <thead className="text-muted print:text-black">
              <tr className="border-b border-line">
                <th className={th} />
                <th className={`${th} text-right`}>Początek</th>
                <th className={`${th} text-right`}>Koniec</th>
                <th className={`${th} text-right`}>Zużycie</th>
              </tr>
            </thead>
            <tbody>
              {r.meters.map((m) => (
                <tr key={m.key} className="border-b border-line">
                  <td className={`${td} font-medium`}>
                    {m.name}
                    <span className="block text-xs font-normal text-muted">
                      {m.kindLabel} · {m.forLaundry ? "do pralni" : "inne prace (bez kosztu)"}
                    </span>
                  </td>
                  <td className={`${td} text-right`}>
                    {m.start ? fmtNum(m.start.value, 3) : "—"}
                    {m.start ? <span className="block text-xs text-muted">{formatDate(m.start.date)}</span> : null}
                  </td>
                  <td className={`${td} text-right`}>
                    {m.end ? fmtNum(m.end.value, 3) : "—"}
                    {m.end ? <span className="block text-xs text-muted">{formatDate(m.end.date)}</span> : null}
                  </td>
                  <td className={`${td} text-right font-semibold whitespace-nowrap`}>
                    {m.used !== null ? `${fmtNum(m.used, 3)} ${m.unit}` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2 className="mt-4 mb-2 text-lg font-semibold">Wymiany chemii</h2>
          {r.chemicalRows.length === 0 ? (
            <p className="text-sm text-muted">Brak wymian w tym miesiącu.</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {r.chemicalRows.map((c) => (
                  <tr key={c.name} className="border-b border-line">
                    <td className={`${td} font-medium`}>{c.name}</td>
                    <td className={`${td} text-right`}>{c.count} ×</td>
                    {user.isAdmin ? <td className={`${td} text-right`}>{c.cost !== null ? fmtZl(c.cost) : "brak ceny"}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {user.isAdmin ? (
        <section className="card max-w-2xl p-5 print:border-black">
          <h2 className="mb-2 text-lg font-semibold">Koszt prania 1 kg</h2>
          <table className="w-full text-sm">
            <tbody>
              {r.laundryMeters.map((m) => (
                <tr key={m.key} className="border-b border-line">
                  <td className={td}>
                    {m.name}
                    {m.used !== null && m.price !== null ? (
                      <span className="text-muted">
                        {" "}
                        ({fmtNum(m.used, 3)} {m.unit} × {fmtNum(m.price, 4)} zł)
                      </span>
                    ) : null}
                  </td>
                  <td className={`${td} text-right`}>{m.cost !== null ? fmtZl(m.cost) : "—"}</td>
                </tr>
              ))}
              <tr className="border-b border-line">
                <td className={td}>Chemia</td>
                <td className={`${td} text-right`}>{fmtZl(r.chemicalCost)}</td>
              </tr>
              <tr className="border-b border-line font-semibold">
                <td className={td}>Razem koszty</td>
                <td className={`${td} text-right`}>{fmtZl(r.totalCost)}</td>
              </tr>
              <tr className="border-b border-line">
                <td className={td}>Wyprane kilogramy ({r.kgSource})</td>
                <td className={`${td} text-right`}>{fmtNum(r.kgForCost)} kg</td>
              </tr>
              <tr className="text-lg font-bold">
                <td className={td}>Koszt na 1 kg</td>
                <td className={`${td} text-right whitespace-nowrap`}>{r.costPerKg !== null ? `${fmtZl(r.costPerKg)} / kg` : "—"}</td>
              </tr>
            </tbody>
          </table>
          {r.missing.length ? (
            <p className="mt-3 text-sm text-accent">Koszt może być niepełny: {r.missing.join("; ")}.</p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
