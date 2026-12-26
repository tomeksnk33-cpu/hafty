import { z } from "zod";

import { MAX_CM, MAX_DISTANCES, MAX_PLACEMENTS, MAX_SIZES } from "./geometry";

export const STREET_FOLDER = "street-autonomy";

export const nameField = (message: string) =>
  z.string().trim().min(1, message).max(120, "Nazwa może mieć najwyżej 120 znaków");

const percent = z.number().min(0).max(100);
const cm = z.number().positive().max(MAX_CM);
const anchor = z.union([z.literal(0), z.literal(0.5), z.literal(1)]);
const note = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Opis może mieć najwyżej ${max} znaków`)
    .transform((value) => value || null);

export const streetItemSchema = z.object({
  collectionId: z.string().nullable(),
  collectionName: z.string(),
  itemId: z.string().nullable(),
  modelId: z.string().min(1, "Wybierz model"),
  placements: z
    .array(
      z.object({
        logoId: z.string().min(1, "Wybierz logo"),
        x: percent,
        y: percent,
        widthPct: z.number().min(1).max(100),
        rotation: z.number().min(-180).max(180),
        notes: note(1000),
        sizes: z
          .array(
            z.object({
              size: z.string().trim().min(1).max(20).nullable(),
              widthCm: cm,
              heightCm: cm,
            }),
          )
          .min(1, "Podaj rozmiar logo")
          .max(MAX_SIZES),
        distances: z
          .array(z.object({ x: percent, y: percent, logoX: anchor, logoY: anchor, cm, label: note(100) }))
          .min(1, "Zaznacz przynajmniej jedną odległość")
          .max(MAX_DISTANCES),
      }),
    )
    .min(1, "Dodaj przynajmniej jedno logo")
    .max(MAX_PLACEMENTS),
});

export type StreetItemInput = z.input<typeof streetItemSchema>;
