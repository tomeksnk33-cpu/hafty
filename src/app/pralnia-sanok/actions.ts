"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { Prisma } from "@/generated/prisma/client";
import { SanokMeter } from "@/generated/prisma/enums";
import { requireLaundrySanokUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { dayDate, parseDay, parseNumber, r2 } from "@/lib/sanok/data";

// Pralnia Sanok: wpisy robi każdy pracownik z dostępem, listy (klienci, pralki,
// chemia) i ceny zmienia administrator.

const BASE = "/pralnia-sanok";

function back(path: string, params: Record<string, string | undefined>): never {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
  revalidatePath(BASE, "layout");
  redirect(`${BASE}/${path}${q.size ? "?" + q : ""}`);
}

async function requireAdmin() {
  const user = await requireLaundrySanokUser();
  if (!user.isAdmin) redirect(`${BASE}/przyjecie?blad=${encodeURIComponent("Tylko administrator może to zmienić.")}`);
  return user;
}

const text = (v: FormDataEntryValue | null, max = 120) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// ---------- przyjęcie prania ----------

export async function addIntake(formData: FormData) {
  const user = await requireLaundrySanokUser();
  const day = parseDay(formData.get("day"));
  const clientId = text(formData.get("clientId"), 64);
  const kg = parseNumber(formData.get("kg"));
  if (!clientId || kg === null || kg <= 0) back("przyjecie", { dzien: day, blad: "Wpisz ilość kilogramów większą od zera." });

  const client = await prisma.sanokClient.findUnique({ where: { id: clientId }, select: { name: true } });
  if (!client) back("przyjecie", { dzien: day, blad: "Nie ma takiego klienta." });

  await prisma.sanokIntake.create({
    data: { clientId, kg: r2(kg), date: dayDate(day), workerName: user.name, userId: user.id },
  });
  back("przyjecie", { dzien: day, ok: `${client.name}: ${String(r2(kg)).replace(".", ",")} kg` });
}

/** Nowy klient dodany przez pracownika przy przyjęciu prania (zmiany i ukrywanie: administrator). */
export async function addClient(formData: FormData) {
  await requireLaundrySanokUser();
  const day = parseDay(formData.get("day"));
  const name = text(formData.get("name"));
  if (!name) back("przyjecie", { dzien: day, blad: "Podaj nazwę klienta." });
  try {
    await prisma.sanokClient.create({ data: { name } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      back("przyjecie", { dzien: day, blad: `Klient „${name}” już jest na liście.` });
    }
    throw error;
  }
  back("przyjecie", { dzien: day, ok: `Dodano klienta: ${name}` });
}

export async function deleteIntake(formData: FormData) {
  await requireLaundrySanokUser();
  const day = parseDay(formData.get("day"));
  await prisma.sanokIntake.deleteMany({ where: { id: text(formData.get("id"), 64) } });
  back("przyjecie", { dzien: day });
}

// ---------- pralki ----------

export async function addMachineLoad(formData: FormData) {
  const user = await requireLaundrySanokUser();
  const day = parseDay(formData.get("day"));
  const machineId = text(formData.get("machineId"), 64);
  const programId = text(formData.get("programId"), 64) || null;
  const kg = parseNumber(formData.get("kg"));
  if (!machineId || kg === null || kg <= 0) back("pralki", { dzien: day, blad: "Wpisz ilość kilogramów większą od zera." });

  const [machine, program] = await Promise.all([
    prisma.sanokMachine.findUnique({ where: { id: machineId }, select: { name: true } }),
    programId ? prisma.sanokProgram.findUnique({ where: { id: programId }, select: { name: true } }) : null,
  ]);
  if (!machine) back("pralki", { dzien: day, blad: "Nie ma takiej pralki." });
  if (programId && !program) back("pralki", { dzien: day, blad: "Nie ma takiego programu." });

  await prisma.sanokMachineLoad.create({
    data: { machineId, programId, date: dayDate(day), kg: r2(kg), workerName: user.name },
  });
  back("pralki", { dzien: day, ok: `${machine.name}: ${String(r2(kg)).replace(".", ",")} kg${program ? ", " + program.name : ""}` });
}

export async function deleteMachineLoad(formData: FormData) {
  await requireLaundrySanokUser();
  await prisma.sanokMachineLoad.deleteMany({ where: { id: text(formData.get("id"), 64) } });
  back("pralki", { dzien: parseDay(formData.get("day")) });
}

// ---------- chemia ----------

export async function addChemicalChange(formData: FormData) {
  const user = await requireLaundrySanokUser();
  const day = parseDay(formData.get("day"));
  const chemicalId = text(formData.get("chemicalId"), 64);
  const chem = await prisma.sanokChemical.findUnique({ where: { id: chemicalId }, select: { name: true } });
  if (!chem) back("chemia", { dzien: day, blad: "Nie ma takiego środka." });

  await prisma.sanokChemicalChange.create({ data: { chemicalId, date: dayDate(day), workerName: user.name } });
  back("chemia", { dzien: day, ok: `Wymiana: ${chem.name}` });
}

export async function deleteChemicalChange(formData: FormData) {
  await requireLaundrySanokUser();
  await prisma.sanokChemicalChange.deleteMany({ where: { id: text(formData.get("id"), 64) } });
  back("chemia", { dzien: parseDay(formData.get("day")) });
}

// ---------- liczniki i suma miesiąca ----------

export async function addMeterReadings(formData: FormData) {
  const user = await requireLaundrySanokUser();
  const day = parseDay(formData.get("day"));
  const meters = await prisma.sanokMeterDevice.findMany({ where: { active: true }, select: { id: true } });
  const data: Prisma.SanokMeterReadingCreateManyInput[] = [];
  for (const m of meters) {
    const raw = text(formData.get(`m_${m.id}`));
    if (raw === "") continue;
    const value = parseNumber(raw);
    if (value === null) back("liczniki", { dzien: day, blad: "Stan licznika musi być liczbą." });
    data.push({ meterId: m.id, value, date: dayDate(day), workerName: user.name });
  }
  if (!data.length) back("liczniki", { dzien: day, blad: "Wpisz stan przynajmniej jednego licznika." });

  await prisma.sanokMeterReading.createMany({ data });
  back("liczniki", { dzien: day, ok: "Zapisano stany liczników" });
}

export async function deleteMeterReading(formData: FormData) {
  await requireLaundrySanokUser();
  await prisma.sanokMeterReading.deleteMany({ where: { id: text(formData.get("id"), 64) } });
  back("liczniki", { dzien: parseDay(formData.get("day")) });
}

export async function saveMonthKg(formData: FormData) {
  const user = await requireLaundrySanokUser();
  const month = text(formData.get("month"), 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) back("liczniki", {});
  const raw = text(formData.get("kg"));
  const kg = raw === "" ? null : parseNumber(raw);
  if (raw !== "" && kg === null) back("liczniki", { miesiac: month, blad: "Suma kilogramów musi być liczbą." });

  await prisma.sanokMonth.upsert({
    where: { month },
    create: { month, washedKg: kg === null ? null : r2(kg), updatedBy: user.name },
    update: { washedKg: kg === null ? null : r2(kg), updatedBy: user.name },
  });
  back("liczniki", { miesiac: month, ok: "Zapisano sumę kilogramów miesiąca" });
}

// ---------- ustawienia (administrator) ----------

type ListKind = "client" | "machine" | "chemical" | "meter" | "program";
const listKind = (v: FormDataEntryValue | null): ListKind | null =>
  v === "client" || v === "machine" || v === "chemical" || v === "meter" || v === "program" ? v : null;
const meterKindOf = (v: FormDataEntryValue | null): SanokMeter | null =>
  v === SanokMeter.GAS || v === SanokMeter.WATER || v === SanokMeter.POWER ? v : null;

function isDuplicate(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export async function addListItem(formData: FormData) {
  await requireAdmin();
  const kind = listKind(formData.get("kind"));
  const name = text(formData.get("name"));
  if (!kind || !name) back("ustawienia", { blad: "Podaj nazwę." });
  const price = kind === "chemical" ? parseNumber(formData.get("price")) : null;
  try {
    if (kind === "client") await prisma.sanokClient.create({ data: { name } });
    else if (kind === "machine") await prisma.sanokMachine.create({ data: { name } });
    else if (kind === "program") await prisma.sanokProgram.create({ data: { name } });
    else if (kind === "meter") {
      const meterKind = meterKindOf(formData.get("meterKind"));
      if (!meterKind) back("ustawienia", { blad: "Wybierz rodzaj licznika." });
      await prisma.sanokMeterDevice.create({ data: { name, kind: meterKind, forLaundry: formData.get("forLaundry") === "on" } });
    } else await prisma.sanokChemical.create({ data: { name, price } });
  } catch (error) {
    if (isDuplicate(error)) back("ustawienia", { blad: `„${name}” już jest na liście.` });
    throw error;
  }
  back("ustawienia", { ok: `Dodano: ${name}` });
}

export async function updateListItem(formData: FormData) {
  await requireAdmin();
  const kind = listKind(formData.get("kind"));
  const id = text(formData.get("id"), 64);
  const name = text(formData.get("name"));
  if (!kind || !id || !name) back("ustawienia", { blad: "Podaj nazwę." });
  const active = formData.get("active") === "on";
  try {
    if (kind === "client") await prisma.sanokClient.update({ where: { id }, data: { name, active } });
    else if (kind === "machine") await prisma.sanokMachine.update({ where: { id }, data: { name, active } });
    else if (kind === "program") await prisma.sanokProgram.update({ where: { id }, data: { name, active } });
    else if (kind === "meter") {
      await prisma.sanokMeterDevice.update({ where: { id }, data: { name, active, forLaundry: formData.get("forLaundry") === "on" } });
    } else {
      const raw = text(formData.get("price"));
      const price = raw === "" ? null : parseNumber(raw);
      if (raw !== "" && price === null) back("ustawienia", { blad: "Cena musi być liczbą." });
      await prisma.sanokChemical.update({ where: { id }, data: { name, active, price } });
    }
  } catch (error) {
    if (isDuplicate(error)) back("ustawienia", { blad: `„${name}” już jest na liście.` });
    throw error;
  }
  back("ustawienia", { ok: `Zapisano: ${name}` });
}

export async function savePrices(formData: FormData) {
  await requireAdmin();
  const read = (f: string) => {
    const raw = text(formData.get(f));
    if (raw === "") return null;
    const n = parseNumber(raw);
    if (n === null) back("ustawienia", { blad: "Ceny muszą być liczbami." });
    return n;
  };
  const data = { gasPrice: read("gasPrice"), waterPrice: read("waterPrice"), powerPrice: read("powerPrice") };
  await prisma.sanokSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
  back("ustawienia", { ok: "Zapisano ceny" });
}
