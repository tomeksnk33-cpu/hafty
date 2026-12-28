import "server-only";

import path from "node:path";

import PDFDocument from "pdfkit";

import { openFile } from "@/lib/storage";

import type { StreetItem } from "./data";
import { anchorName, distanceCode, formatCm, layoutDrawing, placementColor } from "./geometry";
import { collectionNames, formatPieces, logoSizeFor, productionNumber, sumPieces } from "./orders";

export type OrderPdfData = {
  number: number;
  createdAt: Date;
  createdBy: string;
  notes: string | null;
  items: { item: StreetItem; collectionName: string; sizes: { size: string; quantity: number }[] }[];
};

const MARGIN = 40;
const PAGE = { width: 595.28, height: 841.89 };
const WIDTH = PAGE.width - 2 * MARGIN;
const BOTTOM = PAGE.height - 60;
const INK = "#1c1917";
const MUTED = "#6b6560";
const LINE = "#d6d0c7";
const ACCENT = "#9d2f3f";

const font = (name: string) => path.join(process.cwd(), "assets", "fonts", "roboto", name);

/** Obrazki zlecenia, każdy pobrany raz. Brak któregoś przerywa zlecenie — rysunek byłby mylący. */
async function loadImages(items: OrderPdfData["items"]) {
  const pathnames = [
    ...new Set(items.flatMap(({ item }) => [item.model.pathname, ...item.placements.map((p) => p.logo.pathname)])),
  ];
  const files = await Promise.all(
    pathnames.map(async (pathname) => {
      const file = await openFile(pathname);
      if (!file) throw new Error(`Brak obrazka w magazynie: ${pathname}`);

      return [pathname, Buffer.from(await new Response(file.body).arrayBuffer())] as const;
    }),
  );

  return new Map(files);
}

/** PDF dla wykonawcy: tabela ilości, a potem każdy model z rysunkiem i wymiarami logo. */
export async function buildOrderPdf(order: OrderPdfData): Promise<Buffer> {
  const buffers = await loadImages(order.items);
  const collections = collectionNames(order.items);
  const title = `Zlecenie produkcyjne ${productionNumber(order.number)}`;

  const doc = new PDFDocument({
    size: "A4",
    // Podział na strony robimy sami; dolny margines 0 pozwala pisać w stopce.
    margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 0 },
    bufferPages: true,
    font: font("Roboto-Regular.ttf"),
    info: { Title: title, Author: "STREET AUTONOMY" },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  doc.registerFont("regular", font("Roboto-Regular.ttf"));
  doc.registerFont("bold", font("Roboto-Bold.ttf"));

  // Raz otwarty obrazek trafia do pliku raz, nawet gdy rysujemy go na wielu stronach.
  const opener = doc as unknown as { openImage(source: Buffer): PDFKit.Mixins.ImageSrc };
  const images = new Map([...buffers].map(([pathname, buffer]) => [pathname, opener.openImage(buffer)]));
  const image = (pathname: string) => images.get(pathname)!;

  let y = MARGIN;
  /** Nagłówek stron, na które przechodzi karta modelu. */
  let continued = "";

  const ensure = (height: number) => {
    if (y + height <= BOTTOM) return false;
    doc.addPage();
    y = MARGIN;
    if (continued) y += put(continued, y, { size: 11, bold: true, color: MUTED }) + 12;
    return true;
  };

  type TextStyle = { size?: number; bold?: boolean; color?: string; x?: number; width?: number; align?: "left" | "right" };

  const style = ({ size = 10, bold = false, color = INK }: TextStyle) =>
    doc.font(bold ? "bold" : "regular").fontSize(size).fillColor(color);

  /** Tekst w podanym miejscu; zwraca jego wysokość i nie przesuwa `y`. */
  const put = (text: string, top: number, options: TextStyle = {}) => {
    const { x = MARGIN, width = WIDTH, align = "left" } = options;
    style(options);
    const height = doc.heightOfString(text, { width });
    doc.text(text, x, top, { width, align });
    return height;
  };

  /** Akapit; długie teksty (uwagi) dzielimy na wiersze, żeby zmieściły się na kolejnych stronach. */
  const paragraph = (text: string, options: TextStyle = {}) => {
    for (const row of text.split("\n")) {
      style(options);
      const height = doc.heightOfString(row || " ", { width: options.width ?? WIDTH });
      ensure(height);
      put(row || " ", y, options);
      y += height;
    }
  };

  const rule = (color = LINE) =>
    doc.moveTo(MARGIN, y).lineTo(MARGIN + WIDTH, y).lineWidth(0.7).strokeColor(color).stroke();

  type Column = { x: number; width: number; align?: "left" | "right" };

  const row = (cells: string[], columns: Column[], options: TextStyle & { boldFrom?: number } = {}) => {
    const cellStyle = (index: number) => ({ ...options, bold: options.bold || index >= (options.boldFrom ?? 99) });
    const height = Math.max(
      ...cells.map((cell, index) => {
        style(cellStyle(index));
        return doc.heightOfString(cell, { width: columns[index].width });
      }),
    );
    cells.forEach((cell, index) =>
      put(cell, y + 4, { ...cellStyle(index), ...columns[index], x: MARGIN + columns[index].x }),
    );
    y += height + 8;
    rule();
  };

  // ---------- Strona z podsumowaniem ----------
  y += put("STREET AUTONOMY", y, { size: 10, bold: true, color: ACCENT }) + 4;
  y += put(title, y, { size: 22, bold: true }) + 12;

  for (const [label, value] of [
    [collections.length > 1 ? "Kolekcje" : "Kolekcja", collections.join(", ")],
    ["Data", order.createdAt.toLocaleDateString("pl-PL", { dateStyle: "long", timeZone: "Europe/Warsaw" })],
    ["Zlecający", order.createdBy],
  ]) {
    put(label, y, { color: MUTED, size: 11 });
    y += put(value, y, { x: MARGIN + 80, width: WIDTH - 80, bold: true, size: 11 }) + 4;
  }

  y += 14;
  const totals: Column[] = [
    { x: 0, width: 280 },
    { x: 290, width: 100 },
    { x: 400, width: WIDTH - 400, align: "right" },
  ];
  const totalsHead = () => row(["Model", "Rozmiar", "Ilość"], totals, { color: MUTED });
  totalsHead();

  order.items.forEach(({ item, collectionName, sizes }, index) => {
    // Przy jednej kolekcji wystarcza jej nazwa nad tabelą.
    const label = `${index + 1}. ${item.model.name}${collections.length > 1 ? `\nKolekcja: ${collectionName}` : ""}`;
    sizes.forEach(({ size, quantity }, sizeIndex) => {
      if (ensure(70)) totalsHead();
      // Nazwa także po przejściu na nową stronę, żeby było wiadomo, czego dotyczy wiersz.
      const name = sizeIndex === 0 || y < MARGIN + 30 ? label : "";
      row([name, size, formatPieces(quantity)], totals, { size: 11, boldFrom: 1 });
    });
    if (sizes.length > 1) {
      ensure(24);
      row(["", "Razem", formatPieces(sumPieces(sizes))], totals, { size: 10, color: MUTED });
    }
  });

  ensure(34);
  y += 4;
  row(["Razem w zleceniu", "", formatPieces(sumPieces(order.items.flatMap((entry) => entry.sizes)))], totals, {
    size: 13,
    bold: true,
  });

  if (order.notes) {
    y += 16;
    ensure(40);
    paragraph("Uwagi do zlecenia", { bold: true, size: 12 });
    y += 4;
    paragraph(order.notes, { size: 11 });
  }

  // ---------- Karty modeli ----------
  order.items.forEach(({ item, collectionName, sizes }, index) => {
    const { model, placements } = item;

    doc.addPage();
    y = MARGIN;
    continued = `${index + 1}. ${model.name} — ciąg dalszy`;
    y += put(`${index + 1}. ${model.name}`, y, { size: 17, bold: true }) + 4;
    y += put(`Kolekcja: ${collectionName}`, y, { size: 11, color: MUTED }) + 2;
    y += put(
      `${sizes.map(({ size, quantity }) => `${size}: ${formatPieces(quantity)}`).join("   ·   ")}   ·   razem ${formatPieces(sumPieces(sizes))}`,
      y,
      { size: 11, color: MUTED },
    );
    y += 10;

    const scale = Math.min(WIDTH / model.width, 430 / model.height);
    const left = MARGIN + (WIDTH - model.width * scale) / 2;
    const drawing = layoutDrawing(
      model,
      placements.map((placement) => ({
        ...placement,
        distances: placement.distances.map((distance) => ({ ...distance, text: formatCm(distance.cm) })),
      })),
    );
    const { unit } = drawing;

    doc.save();
    doc.translate(left, y).scale(scale);
    doc.rect(0, 0, model.width, model.height).clip();
    doc.image(image(model.pathname), 0, 0, { width: model.width, height: model.height });

    for (const { placement, index: logoIndex, box, color } of drawing.layers) {
      const corner = [box.cx - box.width / 2, box.cy - box.height / 2] as const;

      doc.save();
      doc.rotate(placement.rotation, { origin: [box.cx, box.cy] });
      doc.image(image(placements[logoIndex].logo.pathname), ...corner, { width: box.width, height: box.height });
      doc.rect(...corner, box.width, box.height).lineWidth(unit * 0.5).strokeColor("#ffffff").stroke();
      doc
        .rect(...corner, box.width, box.height)
        .lineWidth(unit * 0.25)
        .dash(unit, { space: unit * 0.7 })
        .strokeColor(color)
        .stroke()
        .undash();
      doc.restore();
    }

    for (const { from, to, color, heads } of drawing.lines) {
      for (const [stroke, width] of [["#ffffff", 0.9], [color, 0.4]] as const) {
        doc.moveTo(from.x, from.y).lineTo(to.x, to.y).lineWidth(unit * width).strokeColor(stroke).stroke();
      }
      for (const head of heads) doc.polygon(...head.map(({ x, y }) => [x, y] as [number, number])).fill(color);
      for (const [stroke, width] of [["#ffffff", 0.7], [color, 0.35]] as const) {
        doc.circle(from.x, from.y, unit * 1.1).lineWidth(unit * width).strokeColor(stroke).stroke();
      }
      doc.circle(to.x, to.y, unit * 0.6).lineWidth(unit * 0.2).fillAndStroke(color, "#ffffff");
    }

    for (const { text, color, label, width, height } of drawing.lines) {
      doc
        .roundedRect(label.x - width / 2, label.y - height / 2, width, height, unit)
        .lineWidth(unit * 0.3)
        .fillAndStroke(color, "#ffffff");
      style({ size: unit * 2.9, bold: true, color: "#ffffff" });
      doc.text(text, label.x - doc.widthOfString(text) / 2, label.y - doc.currentLineHeight() / 2, { lineBreak: false });
    }

    doc.restore();
    doc.rect(left, y, model.width * scale, model.height * scale).lineWidth(0.7).strokeColor(LINE).stroke();
    y += model.height * scale + 16;

    placements.forEach((placement, logoIndex) => {
      const color = placementColor(logoIndex);
      const thumb = { width: 60, height: 32 };

      // Nagłówek logo razem z początkiem tabeli, żeby nie został sam na dole strony.
      ensure(100);
      doc.circle(MARGIN + 10, y + 16, 10).fill(color);
      style({ size: 11, bold: true, color: "#ffffff" });
      const digit = String(logoIndex + 1);
      doc.text(digit, MARGIN + 10 - doc.widthOfString(digit) / 2, y + 16 - doc.currentLineHeight() / 2, { lineBreak: false });
      // Szare tło, żeby było widać też białe logo.
      doc.rect(MARGIN + 28, y, thumb.width, thumb.height).fill("#d6d3d1");
      doc.image(image(placement.logo.pathname), MARGIN + 31, y + 3, {
        fit: [thumb.width - 6, thumb.height - 6],
        align: "center",
        valign: "center",
      });
      const nameHeight = put(`Logo: ${placement.logo.name}`, y + 8, {
        x: MARGIN + 98,
        width: WIDTH - 98,
        size: 12,
        bold: true,
      });
      y += Math.max(thumb.height, nameHeight + 8) + 6;

      const columns: Column[] = [
        { x: 0, width: 120 },
        { x: 130, width: 100 },
        { x: 240, width: WIDTH - 240 },
      ];
      const head = () => row(["Rozmiar ubrania", "Ilość", "Logo (szer. × wys.)"], columns, { size: 9, color: MUTED });
      head();
      for (const { size, quantity } of sizes) {
        if (ensure(24)) head();
        const logo = logoSizeFor(placement, size);
        if (!logo) throw new Error(`Brak wymiaru logo „${placement.logo.name}” dla rozmiaru ${size}`);
        row([size, formatPieces(quantity), `${formatCm(logo.widthCm)} × ${formatCm(logo.heightCm)}`], columns, {
          boldFrom: 2,
        });
      }

      y += 8;
      ensure(36);
      y += put("Odległości", y, { size: 9, color: MUTED }) + 2;
      placement.distances.forEach((distance, distanceIndex) => {
        const text = `${formatCm(distance.cm)} od ${distance.label ?? "zaznaczonego punktu"} do ${anchorName({ x: distance.logoX, y: distance.logoY })}`;
        style({ size: 11 });
        const height = doc.heightOfString(text, { width: WIDTH - 30 });
        ensure(height + 3);
        put(distanceCode(logoIndex, distanceIndex), y, { size: 11, bold: true, color });
        put(text, y, { x: MARGIN + 30, width: WIDTH - 30, size: 11 });
        y += height + 3;
      });

      if (placement.rotation !== 0) {
        y += 4;
        paragraph(`Obrót logo: ${Math.abs(placement.rotation)}° w ${placement.rotation > 0 ? "prawo" : "lewo"}`, { size: 11 });
      }
      if (placement.notes) {
        y += 4;
        paragraph(`Uwagi: ${placement.notes}`, { size: 11 });
      }
      y += 18;
    });
  });

  const { count } = doc.bufferedPageRange();
  for (let page = 0; page < count; page++) {
    doc.switchToPage(page);
    put(title, PAGE.height - 36, { size: 9, color: MUTED });
    put(`Strona ${page + 1} z ${count}`, PAGE.height - 36, { size: 9, color: MUTED, align: "right" });
  }

  doc.end();
  return done;
}
