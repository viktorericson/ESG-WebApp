/**
 * Indlæsning af de tre faktorbiblioteker fra deres Excel-filer. Rene funktioner over et ExcelJS-workbook,
 * så de kan testes uden database. Hvert bibliotek har sin egen struktur og sin egen tabel.
 */
import type { Workbook, Worksheet } from "exceljs";
import type { PcfLibrary } from "@/generated/prisma/enums";

export const LIBRARY_LABELS: Record<PcfLibrary, string> = {
  KLIMAKOMPASSET: "Klimakompasset",
  BR18: "BR18 Tabel 7",
  BCD: "Den Store Klimadatabase",
};

export const LIBRARY_INFO: Record<PcfLibrary, { description: string; sourceUrl: string; attribution: string | null }> = {
  KLIMAKOMPASSET: {
    description: "Energistyrelsens emissionsfaktorer, kg CO2e pr. enhed fordelt på scope 1, 2 og 3. Alle lande og år 2015–2035.",
    sourceUrl: "https://ens.dk/analyser-og-statistik/beregning-af-klimaaftryk",
    attribution: "Klimakompassets emissionsfaktorer, Energistyrelsen",
  },
  BR18: {
    description: "Bygningsreglementets Tabel 7: GWP for byggevarer pr. deklareret enhed (modul A1–A3, C3, C4 og D).",
    sourceUrl: "https://www.bygningsreglementet.dk",
    attribution: "BR18 Tabel 7, Social- og Boligstyrelsen",
  },
  BCD: {
    description: "CONCITO's Store Klimadatabase: kg CO2e pr. kg fødevare (nettovægt), opdelt på landbrug, iLUC, forarbejdning, emballage, transport og detail.",
    sourceUrl: "https://denstoreklimadatabase.dk",
    attribution: "Den Store Klimadatabase, CONCITO (CC BY 4.0)",
  },
};

export const cellValue = (v: unknown): unknown => {
  if (v && typeof v === "object") {
    const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[]; hyperlink?: string };
    if ("result" in o) return o.result;
    if (o.richText) return o.richText.map((r) => r.text).join("");
    if (typeof o.text === "string") return o.text;
    if (typeof o.hyperlink === "string") return o.hyperlink;
  }
  return v;
};

export const text = (v: unknown) => {
  const raw = cellValue(v);
  if (raw === null || raw === undefined) return null;
  const s = String(raw).replace(/ /g, " ").replace(/\s+/g, " ").trim();
  return s === "" || s === "-" ? null : s;
};

/** Tal fra en celle. Tekst med dansk decimalkomma accepteres. Tomt → null. */
export const number = (v: unknown) => {
  const raw = cellValue(v);
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const n = Number(String(raw).trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** Kolonne-indeks (1-baseret) ud fra overskrifterne i en række */
function headerIndex(ws: Worksheet, rowNo: number) {
  const map = new Map<string, number>();
  ws.getRow(rowNo).eachCell((c, col) => {
    const t = text(c.value);
    if (t) map.set(t.toLowerCase(), col);
  });
  return (...names: string[]) => {
    for (const n of names) {
      const i = map.get(n.toLowerCase());
      if (i) return i;
    }
    return 0;
  };
}

// ---------- Klimakompasset ----------

export type KKRow = {
  year: number;
  key: string;
  country: string;
  mainCategory: string;
  category: string;
  parameter1: string | null;
  parameter2: string | null;
  unit: string;
  scope1: number;
  scope2: number;
  scope3: number;
  outsideScopes: number;
  source: string | null;
};

/** Ét ark pr. år ("2025v6"), overskrift i række 10. Alle lande medtages. */
export function parseKlimakompasset(wb: Workbook): KKRow[] {
  const rows: KKRow[] = [];
  for (const ws of wb.worksheets) {
    const m = /^(\d{4})v\d+$/.exec(ws.name.trim());
    if (!m) continue;
    const year = Number(m[1]);
    const seen = new Set<string>();
    ws.eachRow((row, i) => {
      if (i <= 10) return;
      const key = text(row.getCell(2).value)?.replace(/\s/g, "");
      if (!key || seen.has(key)) return;
      seen.add(key);
      rows.push({
        year,
        key,
        country: text(row.getCell(12).value) ?? "",
        mainCategory: text(row.getCell(3).value) ?? "",
        category: text(row.getCell(4).value) ?? "",
        parameter1: text(row.getCell(5).value),
        parameter2: text(row.getCell(6).value),
        unit: text(row.getCell(7).value) ?? "",
        scope1: number(row.getCell(8).value) ?? 0,
        scope2: number(row.getCell(9).value) ?? 0,
        scope3: number(row.getCell(10).value) ?? 0,
        outsideScopes: number(row.getCell(11).value) ?? 0,
        source: text(row.getCell(13).value),
      });
    });
  }
  if (rows.length === 0) throw new Error("Ingen faktorer fundet. Er det Klimakompassets emissionsfaktorark (ark som \"2025v6\")?");
  return rows;
}

// ---------- BR18 Tabel 7 ----------

export type BR18Row = {
  code: string;
  dataType: string;
  nameDk: string;
  nameOrig: string | null;
  a1a3: number;
  c3: number;
  c4: number;
  d: number;
  declaredFactor: number | null;
  declaredUnit: string | null;
  massFactor: number | null;
  massUnit: string | null;
  url: string | null;
  comment: string | null;
};

export function parseBR18(wb: Workbook): BR18Row[] {
  const ws = wb.worksheets.find((w) => w.rowCount > 1);
  if (!ws) throw new Error("Filen har ingen rækker.");
  const col = headerIndex(ws, 1);
  const c = {
    code: col("Sorterings ID"),
    type: col("Data type"),
    orig: col("Navn DE/ENG"),
    dk: col("Navn DK"),
    a1a3: col("Global Opvarmning, modul A1-A3"),
    c3: col("Global Opvarmning, modul C3"),
    c4: col("Global Opvarmning, modul C4"),
    d: col("Global Opvarmning, modul D"),
    df: col("Deklareret faktor (FU)"),
    du: col("Deklareret enhed (FU)"),
    mf: col("Masse faktor"),
    mu: col("Masse enhed"),
    url: col("Url (link)"),
    comment: col("Kommentar"),
  };
  if (!c.code || !c.dk || !c.a1a3) throw new Error("Kolonnerne \"Sorterings ID\", \"Navn DK\" og \"Global Opvarmning, modul A1-A3\" mangler. Er det BR18 Tabel 7?");
  const rows: BR18Row[] = [];
  const seen = new Set<string>();
  ws.eachRow((row, i) => {
    if (i === 1) return;
    const code = text(row.getCell(c.code).value);
    const nameDk = text(row.getCell(c.dk).value);
    if (!code || !nameDk || seen.has(code)) return;
    seen.add(code);
    const opt = (n: number) => (n ? row.getCell(n).value : null);
    rows.push({
      code,
      dataType: text(opt(c.type)) ?? "",
      nameDk,
      nameOrig: text(opt(c.orig)),
      a1a3: number(opt(c.a1a3)) ?? 0,
      c3: number(opt(c.c3)) ?? 0,
      c4: number(opt(c.c4)) ?? 0,
      d: number(opt(c.d)) ?? 0,
      declaredFactor: number(opt(c.df)),
      declaredUnit: text(opt(c.du)),
      massFactor: number(opt(c.mf)),
      massUnit: text(opt(c.mu)),
      url: text(opt(c.url)),
      comment: text(opt(c.comment)),
    });
  });
  if (rows.length === 0) throw new Error("Ingen faktorer fundet i BR18-filen.");
  return rows;
}

// ---------- Den Store Klimadatabase ----------

export type BCDRow = {
  code: string;
  country: string;
  nameDk: string;
  nameEn: string | null;
  category: string | null;
  categoryDk: string | null;
  total: number;
  agriculture: number;
  iluc: number;
  processing: number;
  packaging: number;
  transport: number;
  retail: number;
};

export const BCD_COUNTRIES = ["DK", "GB", "NL", "FR", "ES"] as const;

/** Ét ark pr. land (DK, GB, NL, FR, ES). DK-arket har danske overskrifter, de øvrige engelske. */
export function parseBCD(wb: Workbook): BCDRow[] {
  const rows: BCDRow[] = [];
  for (const country of BCD_COUNTRIES) {
    const ws = wb.getWorksheet(country);
    if (!ws) continue;
    const col = headerIndex(ws, 1);
    const c = {
      code: col("ID_Ra"),
      nameDk: col("Navn"),
      nameEn: col("Name"),
      productDk: col("Produkt"),
      catDk: col("DSK Kategori"),
      cat: col("Category", "Kategori"),
      total: col("Total kg CO2e/kg", "Total kg CO2-eq/kg"),
      agriculture: col("Landbrug", "Agriculture"),
      iluc: col("ILUC", "iLUC"),
      processing: col("Forarbejdning", "Food processing"),
      packaging: col("Emballage", "Packaging"),
      transport: col("Transport"),
      retail: col("Detail", "Retail"),
    };
    if (!c.code || !c.total) throw new Error(`Arket "${country}" mangler kolonnerne "ID_Ra" eller total kg CO2e/kg.`);
    ws.eachRow((row, i) => {
      if (i === 1) return;
      const code = text(row.getCell(c.code).value);
      const nameDk = text(row.getCell(c.nameDk).value);
      const total = number(row.getCell(c.total).value);
      // Produkter uden værdi for landet (tomme celler) springes over
      if (!code || !nameDk || total === null) return;
      const v = (n: number) => (n ? (number(row.getCell(n).value) ?? 0) : 0);
      rows.push({
        code,
        country,
        nameDk,
        nameEn: c.nameEn ? text(row.getCell(c.nameEn).value) : null,
        category: c.cat ? text(row.getCell(c.cat).value) : null,
        categoryDk: c.catDk ? text(row.getCell(c.catDk).value) : null,
        total,
        agriculture: v(c.agriculture),
        iluc: v(c.iluc),
        processing: v(c.processing),
        packaging: v(c.packaging),
        transport: v(c.transport),
        retail: v(c.retail),
      });
    });
  }
  if (rows.length === 0) throw new Error("Ingen ark med navnene DK, GB, NL, FR eller ES fundet. Er det Den Store Klimadatabase?");
  return rows;
}
