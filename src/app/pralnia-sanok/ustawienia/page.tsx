import { redirect } from "next/navigation";

import { requireLaundrySanokUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import type { SanokMeter } from "@/generated/prisma/enums";
import { METERS, meterKind, sanokSettings } from "@/lib/sanok/data";

import { addListItem, savePrices, updateListItem } from "../actions";
import { Flash } from "../ui";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

type Item = { id: string; name: string; active: boolean; price?: number | null; kind?: SanokMeter; forLaundry?: boolean };

const num = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v).replace(".", ","));

function ListCard({ kind, title, items, hint }: { kind: "client" | "machine" | "chemical" | "meter" | "program"; title: string; items: Item[]; hint: string }) {
  const withPrice = kind === "chemical";
  const isMeter = kind === "meter";
  const laundryBox = (checked: boolean) => (
    <label className="flex items-center gap-1.5 text-sm">
      <input type="checkbox" name="forLaundry" defaultChecked={checked} className="size-4 accent-accent" /> do pralni
    </label>
  );
  return (
    <section className="card p-5">
      <h2 className="mb-1 text-lg font-semibold">{title}</h2>
      <p className="mb-3 text-xs text-muted">{hint}</p>
      <form action={addListItem} className="mb-4 flex flex-wrap items-center gap-2">
        <input type="hidden" name="kind" value={kind} />
        <input name="name" required maxLength={120} placeholder="Nazwa" className="input w-56" />
        {withPrice ? <input name="price" inputMode="decimal" placeholder="Cena opakowania zł" className="input w-44" /> : null}
        {isMeter ? (
          <>
            <select name="meterKind" className="input w-auto" aria-label="Rodzaj licznika" defaultValue="">
              <option value="" disabled>
                Rodzaj…
              </option>
              {METERS.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label} ({m.unit})
                </option>
              ))}
            </select>
            {laundryBox(true)}
          </>
        ) : null}
        <button type="submit" className="btn-primary">
          Dodaj
        </button>
      </form>
      {items.length === 0 ? (
        <p className="text-sm text-muted">Lista jest pusta.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((it) => (
            <li key={it.id} className="py-2">
              <form action={updateListItem} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="kind" value={kind} />
                <input type="hidden" name="id" value={it.id} />
                <input name="name" defaultValue={it.name} required maxLength={120} className="input w-56" aria-label="Nazwa" />
                {withPrice ? (
                  <input name="price" defaultValue={num(it.price)} inputMode="decimal" placeholder="zł" className="input w-28" aria-label="Cena opakowania (zł)" />
                ) : null}
                {isMeter && it.kind ? (
                  <>
                    <span className="text-sm text-muted">{meterKind(it.kind).label}</span>
                    {laundryBox(!!it.forLaundry)}
                  </>
                ) : null}
                <label className="flex items-center gap-1.5 text-sm">
                  <input type="checkbox" name="active" defaultChecked={it.active} className="size-4 accent-accent" /> aktywny
                </label>
                <button type="submit" className="btn-secondary">
                  Zapisz
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default async function SettingsPage({ searchParams }: Props) {
  const user = await requireLaundrySanokUser();
  if (!user.isAdmin) redirect("/pralnia-sanok/przyjecie");
  const search = await searchParams;

  const [clients, machines, chemicals, meters, programs, settings] = await Promise.all([
    prisma.sanokClient.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, active: true } }),
    prisma.sanokMachine.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, active: true } }),
    prisma.sanokChemical.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, active: true, price: true } }),
    prisma.sanokMeterDevice.findMany({
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      select: { id: true, name: true, active: true, kind: true, forLaundry: true },
    }),
    prisma.sanokProgram.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, active: true } }),
    sanokSettings(),
  ]);

  return (
    <div>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Ustawienia Pralni Sanok</h1>
      <Flash search={search} />
      <div className="grid gap-6 lg:grid-cols-2">
        <ListCard kind="client" title="Klienci" items={clients} hint="Pracownicy też mogą dodawać klientów (w Przyjęciu prania). Nieaktywny klient znika z przyjęcia prania, ale zostaje w raportach." />
        <ListCard kind="machine" title="Pralki" items={machines} hint="Nieaktywna pralka znika z listy pralek." />
        <ListCard kind="program" title="Programy chemiczne" items={programs} hint="Wybierane przy wsadzie pralki. Nieaktywny program znika z listy wyboru." />
        <ListCard kind="chemical" title="Środki chemiczne" items={chemicals} hint="Cena jednego opakowania (zł) – każda wymiana liczy się do kosztu prania." />
        <ListCard
          kind="meter"
          title="Liczniki"
          items={meters}
          hint="Np. „Gaz 1”, „Gaz 2”. Do kosztu prania liczą się tylko liczniki zaznaczone „do pralni”; pozostałe są do innych prac."
        />
        <section className="card p-5">
          <h2 className="mb-1 text-lg font-semibold">Ceny mediów</h2>
          <p className="mb-3 text-xs text-muted">Do kosztu prania 1 kg. Zużycie liczy się z różnicy stanów liczników „do pralni” w miesiącu.</p>
          <form action={savePrices} className="grid gap-3">
            {[
              { name: "gasPrice", label: "Gaz", unit: "zł za m³", value: settings.gasPrice },
              { name: "waterPrice", label: "Woda", unit: "zł za m³", value: settings.waterPrice },
              { name: "powerPrice", label: "Prąd", unit: "zł za kWh", value: settings.powerPrice },
            ].map((f) => (
              <label key={f.name} className="flex items-center gap-3">
                <span className="w-16 font-medium">{f.label}</span>
                <input name={f.name} defaultValue={num(f.value)} inputMode="decimal" className="input w-32 text-right" />
                <span className="text-sm text-muted">{f.unit}</span>
              </label>
            ))}
            <div>
              <button type="submit" className="btn-primary">
                Zapisz ceny
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
