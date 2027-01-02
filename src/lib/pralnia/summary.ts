export type Unit = "SZT" | "KG" | "SZT_KG";
export type RouteLine = {
  clientName: string;
  itemName: string;
  quantity: number;
  unit?: Unit;
  weightKg?: number | null;
  /** Numer zawiezionej paczki. */
  packageNo?: number | null;
  /** Metry kwadratowe (firanki, zasłony). */
  areaM2?: number | null;
};

const num = (n: number) => n.toLocaleString("pl-PL", { maximumFractionDigits: 2 });

/** „12,5 kg”, „20 szt.” albo „20 szt. · 8 kg” */
export function formatQty(quantity: number, unit: Unit = "SZT", weightKg?: number | null, areaM2?: number | null) {
  if (areaM2) return `${num(quantity)} szt. · ${num(areaM2)} m²`;
  if (unit === "KG") return `${num(quantity)} kg`;
  if (unit === "SZT_KG") return `${num(quantity)} szt. · ${num(weightKg ?? 0)} kg`;
  return `${num(quantity)} szt.`;
}

type Totals = Map<string, { quantity: number; weightKg: number; areaM2: number; unit: Unit; packages: number[] }>;

const r2 = (n: number) => Math.round(n * 100) / 100;

function add(map: Totals, line: RouteLine) {
  const unit = line.unit ?? "SZT";
  // ta sama nazwa w dwóch jednostkach (zmiana w asortymencie) liczy się osobno
  const key = `${line.itemName}\u0000${unit}`;
  const cur = map.get(key) ?? { quantity: 0, weightKg: 0, areaM2: 0, unit, packages: [] };
  if (line.packageNo != null) cur.packages.push(line.packageNo);
  cur.quantity = r2(cur.quantity + line.quantity);
  cur.weightKg = r2(cur.weightKg + (line.weightKg ?? 0));
  cur.areaM2 = r2(cur.areaM2 + (line.areaM2 ?? 0));
  map.set(key, cur);
}

export const itemName = (key: string) => key.split("\u0000")[0];

/** Grupuje wpisy trasy po kliencie i asortymencie, w kolejności pierwszego wystąpienia. */
export function summarize(lines: RouteLine[]) {
  const byClient = new Map<string, Totals>();
  const totals: Totals = new Map();

  for (const line of lines) {
    const items = byClient.get(line.clientName) ?? new Map();
    add(items, line);
    byClient.set(line.clientName, items);
    add(totals, line);
  }

  return { byClient, totals };
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Treść maila z podsumowaniem trasy: każdy klient osobno i suma całej trasy. */
export function renderRouteMail({
  workerName,
  lineName,
  device,
  finishedAt,
  lines,
  packageNames,
}: {
  /** Numery paczek do pokazania (np. „12-31/12”); bez wpisu — sam numer. */
  packageNames?: Map<number, string>;
  workerName: string;
  /** Stała trasa wybrana przez kierowcę. */
  lineName?: string | null;
  device?: string | null;
  finishedAt: Date;
  lines: RouteLine[];
}) {
  const { byClient, totals } = summarize(lines);
  const worker = workerName || "—";
  const when = finishedAt.toLocaleString("pl-PL", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Warsaw",
  });
  const day = finishedAt.toLocaleDateString("pl-PL", { timeZone: "Europe/Warsaw" });
  const subject = `Trasa ${lineName ? `„${lineName}” ` : ""}${workerName || "pracownika"} – ${day}`;

  const from = device || "nieznane";

  let text = `Podsumowanie trasy${lineName ? ` ${lineName}` : ""} – ${when}\nPracownik: ${worker}\nWysłano z urządzenia: ${from}\n\n`;
  let html = `<h2 style="margin:0 0 4px">Podsumowanie trasy${lineName ? ` ${esc(lineName)}` : ""}</h2><p style="margin:0 0 12px;color:#555">${esc(when)} · Pracownik: <b>${esc(worker)}</b><br>Wysłano z urządzenia: <b>${esc(from)}</b></p>`;
  html += `<table cellpadding="6" style="border-collapse:collapse;font-family:sans-serif;font-size:14px">`;

  for (const [client, items] of byClient) {
    text += `${client}\n`;
    html += `<tr><td colspan="2" style="background:#eef3fa;font-weight:bold">${esc(client)}</td></tr>`;
    for (const [key, { quantity, unit, weightKg, areaM2, packages }] of items) {
      const pk = packages.length ? ` (paczki nr ${packages.map((n) => packageNames?.get(n) ?? n).join(", ")})` : "";
      text += `  - ${itemName(key)}${pk}: ${formatQty(quantity, unit, weightKg, areaM2)}\n`;
      html += `<tr><td style="padding-left:18px;border-bottom:1px solid #eee">${esc(itemName(key) + pk)}</td><td align="right" style="border-bottom:1px solid #eee">${esc(formatQty(quantity, unit, weightKg, areaM2))}</td></tr>`;
    }
    text += "\n";
  }

  text += "RAZEM:\n";
  html += `<tr><td colspan="2" style="background:#1f5fa8;color:#fff;font-weight:bold">RAZEM</td></tr>`;
  for (const [key, { quantity, unit, weightKg, areaM2 }] of totals) {
    text += `  - ${itemName(key)}: ${formatQty(quantity, unit, weightKg, areaM2)}\n`;
    html += `<tr><td style="padding-left:18px">${esc(itemName(key))}</td><td align="right"><b>${esc(formatQty(quantity, unit, weightKg, areaM2))}</b></td></tr>`;
  }
  html += "</table>";

  return { subject, text, html };
}
