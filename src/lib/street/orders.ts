import { z } from "zod";

import type { StreetItem } from "./data";
import { MAX_SIZES } from "./geometry";

/** Reguły zlecenia produkcyjnego wspólne dla kreatora i serwera. */

export const MAX_ORDER_ITEMS = 20;
export const MAX_QUANTITY = 100_000;
const MAX_EMAILS = 5;

export const notesField = z.string().trim().max(2000, "Uwagi mogą mieć najwyżej 2000 znaków");

export const COMMON_SIZES = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];

/** Rozmiary literowe od najmniejszego, potem pozostałe w kolejności dodania. */
export function sortSizes(sizes: string[]) {
  const order = (size: string) => (COMMON_SIZES.includes(size) ? COMMON_SIZES.indexOf(size) : COMMON_SIZES.length);
  return [...sizes].sort((a, b) => order(a) - order(b));
}

type Placement = Pick<StreetItem["placements"][number], "sizes">;

/** Wymiar logo dla rozmiaru ubrania; undefined = w kolekcji go nie podano. */
export function logoSizeFor(placement: Placement, size: string) {
  return placement.sizes.find((row) => row.size === size) ?? placement.sizes.find((row) => row.size === null);
}

/**
 * Rozmiary do wyboru. Gdy logo ma wymiary tylko dla wybranych rozmiarów, innych
 * nie da się zlecić — wykonawca nie wiedziałby, jak duże zrobić logo.
 */
export function orderSizes(placements: Placement[]) {
  const named = [...new Set(placements.flatMap((p) => p.sizes.flatMap((row) => (row.size === null ? [] : [row.size]))))];
  if (named.length === 0) return { sizes: COMMON_SIZES, custom: true };

  return {
    sizes: sortSizes(named.filter((size) => placements.every((placement) => logoSizeFor(placement, size)))),
    custom: false,
  };
}

/** „10” → 10; puste, zero i błędne → null. */
export function parseQuantity(value: string) {
  const text = value.replace(/\s/g, "");
  if (!/^\d{1,6}$/.test(text)) return null;

  const number = Number(text);
  return number > 0 && number <= MAX_QUANTITY ? number : null;
}

/** Adresy rozdzielone przecinkiem, średnikiem albo spacją; null = któryś jest błędny albo brak. */
export function parseEmails(value: string) {
  const emails = [...new Set(value.split(/[\s,;]+/).filter(Boolean))];
  const valid = emails.length > 0 && emails.length <= MAX_EMAILS && emails.every((e) => z.email().max(200).safeParse(e).success);

  return valid ? emails : null;
}

export const EMAIL_PROBLEM = "Podaj poprawny adres e-mail (kilka oddziel przecinkami, najwyżej 5).";

export const streetOrderSchema = z.object({
  email: z.string().max(1100),
  notes: notesField,
  items: z
    .array(
      z.object({
        itemId: z.string().min(1),
        sizes: z
          .array(
            z.object({
              size: z.string().trim().min(1).max(20),
              quantity: z.number().int().min(1).max(MAX_QUANTITY),
            }),
          )
          .min(1, "Wpisz ilość przynajmniej dla jednego rozmiaru")
          .max(MAX_SIZES),
      }),
    )
    .min(1, "Wybierz przynajmniej jeden model")
    .max(MAX_ORDER_ITEMS, `W zleceniu może być najwyżej ${MAX_ORDER_ITEMS} modeli`),
});

export type StreetOrderInput = z.input<typeof streetOrderSchema>;

export function productionNumber(number: number) {
  return `ZP-${String(number).padStart(4, "0")}`;
}

export const formatPieces = (count: number) => `${count.toLocaleString("pl-PL")} szt.`;

export const sumPieces = (rows: { quantity: number }[]) => rows.reduce((sum, row) => sum + row.quantity, 0);

/** Linie zlecenia (po jednej na rozmiar) zebrane w modele. */
export function groupLines<T extends { item: number; modelName: string; collectionName: string }>(lines: T[]) {
  const groups = new Map<number, { modelName: string; collectionName: string; sizes: T[] }>();

  for (const line of lines) {
    const group = groups.get(line.item) ?? { modelName: line.modelName, collectionName: line.collectionName, sizes: [] };
    group.sizes.push(line);
    groups.set(line.item, group);
  }

  return [...groups.values()];
}

/** Nazwy kolekcji bez powtórzeń, w kolejności zlecenia. */
export const collectionNames = (rows: { collectionName: string }[]) => [...new Set(rows.map((row) => row.collectionName))];

/** Ile rozmiarów zlecenia jest zrobionych. */
export function orderProgress(lines: { doneAt: Date | null }[]) {
  const done = lines.filter((line) => line.doneAt).length;
  const complete = done === lines.length;

  return { complete, label: complete ? "✓ Zrealizowane" : done > 0 ? `Zrealizowane rozmiary: ${done} z ${lines.length}` : "Do realizacji" };
}
