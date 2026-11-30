import { parseDanishNumber } from "../pcf/number";

/**
 * Import af en leverandørs varer fra et regneark. Rene funktioner, som både import-dialogen (forhåndsvisning)
 * og serveren (selve importen) bruger, så brugeren ser præcis det, der bliver gemt.
 */

export type Cell = string | number | null;

/** Kolonnevalg. Indeks er 0-baseret; null = kolonnen bruges ikke. */
export type ImportMapping = {
  /** Rækken med overskrifter (0-baseret). Rækker over den (fx et rapporthoved) springes over. null = ingen overskrifter. */
  headerRow: number | null;
  name: number;
  unit: number | null;
  /** Enhed for rækker uden enhed (eller alle rækker, hvis der ikke er valgt en enhedskolonne) */
  unitDefault: string;
  quantity: number | null;
  group: number | null;
};

export type ImportLine = {
  name: string;
  unit: string;
  /** null = ingen mængde i filen; en eksisterende vares mængde røres så ikke */
  quantity: number | null;
  group: string | null;
  /** Eksisterende vare hos leverandøren med samme navn */
  existingId: string | null;
  /** Antal rækker i filen, der er lagt sammen til denne vare */
  rows: number;
};

export type ImportPlan = {
  lines: ImportLine[];
  skipped: { row: number; reason: string }[];
  /** Varegrupper i filen, der ikke findes endnu og oprettes */
  newGroups: string[];
};

export const MAX_IMPORT_ROWS = 5000;
export const WORKSPACE_NAME_MAX = 120;

/** Hvad der sker med varer, der allerede findes i workspacet: mængden lægges til eller overskrives */
export type DuplicateMode = "add" | "replace";

/** Navn til et nyt workspace ud fra filnavnet, fx "Vinhandel Bagsværd.xlsx" → "Vinhandel Bagsværd" */
export const workspaceNameFromFile = (filename: string) =>
  filename
    .replace(/\.[^.]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, WORKSPACE_NAME_MAX) || "Workspace";

/** Et ledigt navn: "Navn", ellers "Navn (2)", "Navn (3)" … (uanset store/små bogstaver) */
export function uniqueName(base: string, taken: string[]): string {
  const used = new Set(taken.map(key));
  if (!used.has(key(base))) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, WORKSPACE_NAME_MAX - 6)} (${n})`;
    if (!used.has(key(candidate))) return candidate;
  }
}

/** Næste "Workspace N", der ikke er brugt */
export function nextWorkspaceName(taken: string[]): string {
  const used = new Set(taken.map(key));
  for (let n = taken.length + 1; ; n++) if (!used.has(key(`Workspace ${n}`))) return `Workspace ${n}`;
}
const NAME_MAX = 200;
const UNIT_MAX = 30;
const GROUP_MAX = 120;

const key = (s: string) => s.trim().toLowerCase();
const cellText = (c: Cell | undefined) => (c === null || c === undefined ? "" : String(c).replace(/\s+/g, " ").trim());

/** Tal fra en celle: Excel-tal som de er, tekst som dansk tal ("1.234,5"). Tom → null, ugyldig → NaN. */
export function cellNumber(c: Cell | undefined): number | null {
  if (typeof c === "number") return Number.isFinite(c) ? c : Number.NaN;
  const t = cellText(c).replace(/\s*(kr\.?|dkk)$/i, "");
  return t === "" ? null : parseDanishNumber(t);
}

/** Første datarække (0-baseret) */
export const firstDataRow = (m: Pick<ImportMapping, "headerRow">) => (m.headerRow === null ? 0 : m.headerRow + 1);

/** Overskrifterne (eller "Kolonne A", "Kolonne B" …, når der ikke er en overskriftsrække) */
export function columnLabels(rows: Cell[][], headerRow: number | null): string[] {
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  return Array.from({ length: width }, (_, i) => {
    const letter = columnLetter(i);
    const h = headerRow !== null ? cellText(rows[headerRow]?.[i]) : "";
    return h ? h : `Kolonne ${letter}`;
  });
}

export function columnLetter(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

const GUESSES: [keyof Pick<ImportMapping, "name" | "unit" | "quantity" | "group">, RegExp][] = [
  ["name", /^(vare(navn|beskrivelse|tekst)?|navn|beskrivelse|tekst|produkt(navn)?|item|description|name)$/i],
  ["unit", /(enhed$|^enh\.?$|^unit$|^uom$)/i],
  ["quantity", /(mængde|antal|^qty$|quantity|^købt$|^stk\.?$)/i],
  ["group", /^(varegruppe|gruppe|kategori|group|category)$/i],
];

/** Hvor mange rækker fra toppen der ledes efter overskrifter (regnearksudtræk har ofte et rapporthoved) */
const HEADER_SCAN = 20;

/** Find overskriftsrækken og gæt kolonnerne ud fra overskrifterne */
export function guessMapping(rows: Cell[][]): ImportMapping {
  const m: ImportMapping = { headerRow: 0, name: 0, unit: null, unitDefault: "stk", quantity: null, group: null };
  // Rækken med flest genkendte overskrifter vinder
  let best = { row: -1, hits: 0 };
  for (let r = 0; r < Math.min(rows.length, HEADER_SCAN); r++) {
    const heads = (rows[r] ?? []).map((c) => (typeof c === "string" ? cellText(c) : ""));
    const hits = GUESSES.filter(([, re]) => heads.some((h) => re.test(h))).length;
    if (hits > best.hits) best = { row: r, hits };
  }
  if (best.row < 0) {
    // Ingen genkendte overskrifter: første række er kun overskrifter, hvis den ikke indeholder tal
    const numeric = (rows[0] ?? []).some((c) => {
      const n = cellNumber(c);
      return n !== null && !Number.isNaN(n);
    });
    m.headerRow = numeric ? null : 0;
    return m;
  }
  m.headerRow = best.row;
  const heads = (rows[best.row] ?? []).map((c) => cellText(c));
  for (const [field, re] of GUESSES) {
    const i = heads.findIndex((h) => re.test(h));
    if (field === "name") m.name = i < 0 ? 0 : i;
    else m[field] = i < 0 ? null : i;
  }
  return m;
}

/**
 * Hvad importen vil gøre. Rækker med samme varenavn (uanset store/små bogstaver) lægges sammen, så gentagne
 * købslinjer bliver til én vare med den samlede mængde. Første rækkes enhed og gruppe bruges.
 */
export function planImport(rows: Cell[][], m: ImportMapping, existingItems: { id: string; name: string }[], existingGroups: { name: string }[]): ImportPlan {
  const existing = new Map(existingItems.map((i) => [key(i.name), i.id]));
  const groups = new Set(existingGroups.map((g) => key(g.name)));
  const byName = new Map<string, ImportLine>();
  const skipped: ImportPlan["skipped"] = [];
  const newGroups = new Map<string, string>();
  const start = firstDataRow(m);

  for (let r = start; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const rowNo = r + 1;
    const name = cellText(row[m.name]);
    const rest = row.some((c, i) => i !== m.name && cellText(c) !== "");
    if (!name) {
      if (rest) skipped.push({ row: rowNo, reason: "Intet varenavn" });
      continue;
    }
    if (name.length > NAME_MAX) {
      skipped.push({ row: rowNo, reason: `Varenavnet er længere end ${NAME_MAX} tegn` });
      continue;
    }
    const unit = (m.unit !== null ? cellText(row[m.unit]) : "") || m.unitDefault.trim();
    if (!unit) {
      skipped.push({ row: rowNo, reason: "Ingen enhed" });
      continue;
    }
    if (unit.length > UNIT_MAX) {
      skipped.push({ row: rowNo, reason: `Enheden er længere end ${UNIT_MAX} tegn` });
      continue;
    }
    const quantity = m.quantity !== null ? cellNumber(row[m.quantity]) : null;
    if (quantity !== null && (Number.isNaN(quantity) || quantity < 0)) {
      skipped.push({ row: rowNo, reason: `Mængden "${cellText(row[m.quantity!])}" er ikke et tal på 0 eller derover` });
      continue;
    }
    const group = m.group !== null ? cellText(row[m.group]).slice(0, GROUP_MAX) || null : null;
    if (group && !groups.has(key(group)) && !newGroups.has(key(group))) newGroups.set(key(group), group);

    const k = key(name);
    const line = byName.get(k);
    if (line) {
      if (quantity !== null) line.quantity = (line.quantity ?? 0) + quantity;
      line.group ??= group;
      line.rows++;
    } else {
      byName.set(k, { name, unit, quantity, group, existingId: existing.get(k) ?? null, rows: 1 });
    }
  }
  return { lines: [...byName.values()], skipped, newGroups: [...newGroups.values()] };
}

/** Simpel CSV-læser: semikolon (dansk Excel) eller komma, citationstegn og linjeskift i felter */
export function parseCsv(text: string): Cell[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [";", "\t", ","].map((s) => [s, firstLine.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: Cell[][] = [];
  let row: Cell[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => (c === "" ? null : c))).filter((r) => r.some((c) => c !== null));
}
