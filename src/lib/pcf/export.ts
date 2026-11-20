/**
 * Excel-eksport af en PCF i samme opbygning som Qlik's "Export PCF to Excel" (capana-pcf-excel):
 *   1. PCF-beregning – én række pr. linje og faktor med formler, totaler, produktoutput og afstemning
 *   2. Metode       – systemgrænse, metode, data, fordeling og kendte datahuller (genereres ud fra dataene)
 *   3. Data         – rådata pr. linje inkl. faktorbibliotek, version og kreditering
 * Rene funktioner: tager færdige data og bygger et ExcelJS-workbook.
 */
import ExcelJS from "exceljs";

export type ExportRow = {
  lineLabel: string;
  category: string;
  site: string;
  inventory: string;
  component: string;
  source: string;
  /** Faktorens navn – null, hvis linjen mangler en faktor */
  factor: string | null;
  factorKind: string | null;
  factorRef: string | null;
  factorCountry: string | null;
  factorSource: string | null;
  library: string | null;
  version: string | null;
  unit: string | null;
  scope1: number | null;
  scope2: number | null;
  scope3: number | null;
  /** Rapporteret mængde efter fordeling (i faktorens enhed) */
  quantity: number | null;
  allocation: string;
  totalBeforeAllocation: number | null;
  note: string | null;
  custom: boolean;
};

export type ExportData = {
  companyName: string;
  cvr: string;
  productName: string;
  year: number;
  outputQuantity: number | null;
  outputUnit: string | null;
  kgPerUnit: number | null;
  outputNote: string | null;
  generatedAt: Date;
  generatedBy: string;
  rows: ExportRow[];
  excluded: string[];
  /** Total beregnet i appen (kg CO2e), til afstemning */
  appTotalKg: number;
  attributions: string[];
};

const COLORS = { header: "FF1B4528", headerText: "FFFFFFFF", value: "FF1F4E79", gap: "FFFCE4D6", custom: "FFFFF2CC", link: "FF2E7D32", total: "FFE2EFDA" };
const fill = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

const HEADERS = [
  "Linje",
  "Kategori",
  "Lokation",
  "Underlokation",
  "Komponent",
  "Emissionsfaktor",
  "Enhed",
  "Mængde",
  "Fordelt?",
  "Total før fordeling",
  "Scope 1-faktor",
  "Scope 2-faktor",
  "Scope 3-faktor",
  "Faktorenhed",
  "Resultat scope 1 (kg CO₂e)",
  "Resultat scope 2 (kg CO₂e)",
  "Resultat scope 3 (kg CO₂e)",
  "Resultat i alt (kg CO₂e)",
  "Andel af total",
  "Faktorkilde",
  "Faktor-ID",
  "Note",
];

const da = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
const dateFmt = new Intl.DateTimeFormat("da-DK", { day: "2-digit", month: "2-digit", year: "numeric" });

export function safeFileName(s: string) {
  return s.normalize("NFC").replace(/[^\p{L}\p{N}\-]+/gu, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 60) || "produkt";
}
export const exportFileName = (d: Pick<ExportData, "productName" | "year">) => `PCF_${safeFileName(d.productName)}_${d.year}.xlsx`;

export function buildPcfWorkbook(d: ExportData): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Capana ESG";
  wb.created = d.generatedAt;
  wb.calcProperties.fullCalcOnLoad = true;
  buildCalculation(wb, d);
  buildMethodology(wb, d);
  buildData(wb, d);
  return wb;
}

function buildCalculation(wb: ExcelJS.Workbook, d: ExportData) {
  const ws = wb.addWorksheet("PCF-beregning", { views: [{ state: "frozen", ySplit: 4 }] });
  ws.getCell("A1").value = `Foreløbig vugge-til-port PCF – ${d.productName}, ${d.year}`;
  ws.getCell("A1").font = { bold: true, size: 14 };
  ws.getCell("A2").value = `Kilde: Capana ESG, PCF for ${d.companyName} (CVR ${d.cvr}). Eksporteret ${dateFmt.format(d.generatedAt)} af ${d.generatedBy}. Værdierne er appens data på eksporttidspunktet.`;
  ws.getCell("A2").font = { italic: true, color: { argb: "FF595959" } };

  const header = ws.getRow(4);
  header.values = HEADERS;
  header.font = { bold: true, color: { argb: COLORS.headerText } };
  header.alignment = { vertical: "middle", wrapText: true };
  header.height = 32;
  header.eachCell((c) => (c.fill = fill(COLORS.header)));

  const first = 5;
  const last = first + Math.max(d.rows.length, 1) - 1;
  const totalRow = last + 2;
  // Resultaterne gemmes også i cellerne, så forhåndsvisninger (Mail, Quick Look, Teams) viser tal; Excel genberegner
  const res = d.rows.map((r) => {
    const q = r.quantity;
    const s1 = q === null ? 0 : q * (r.scope1 ?? 0);
    const s2 = q === null ? 0 : q * (r.scope2 ?? 0);
    const s3 = q === null ? 0 : q * (r.scope3 ?? 0);
    return { s1, s2, s3, total: s1 + s2 + s3 };
  });
  const sum = (k: "s1" | "s2" | "s3" | "total") => res.reduce((a, x) => a + x[k], 0);
  const grand = sum("total");
  d.rows.forEach((r, i) => {
    const n = first + i;
    const row = ws.getRow(n);
    const x = res[i];
    row.values = [
      r.lineLabel,
      r.category,
      r.site,
      r.inventory,
      r.component || null,
      r.factor ?? "Ingen emissionsfaktor",
      r.unit,
      r.quantity,
      r.allocation,
      r.totalBeforeAllocation,
      r.scope1,
      r.scope2,
      r.scope3,
      r.unit ? `kg CO₂e/${r.unit}` : null,
      { formula: `IF(ISNUMBER($H${n}),$H${n}*N(K${n}),0)`, result: x.s1 },
      { formula: `IF(ISNUMBER($H${n}),$H${n}*N(L${n}),0)`, result: x.s2 },
      { formula: `IF(ISNUMBER($H${n}),$H${n}*N(M${n}),0)`, result: x.s3 },
      { formula: `SUM(O${n}:Q${n})`, result: x.total },
      { formula: `IF($R$${totalRow}=0,0,R${n}/$R$${totalRow})`, result: grand === 0 ? 0 : x.total / grand },
      r.factorSource,
      r.factorRef,
      [r.note, gapNote(r)].filter(Boolean).join(" ") || null,
    ];
    // Værdier fra appen med blåt, formler med sort (som i Qlik-eksporten)
    for (const col of [8, 10, 11, 12, 13]) row.getCell(col).font = { color: { argb: COLORS.value } };
    if (r.factor === null || r.quantity === null) {
      for (let col = 1; col <= HEADERS.length; col++) row.getCell(col).fill = fill(COLORS.gap);
    } else if (r.custom) for (const col of [6, 11, 12, 13]) row.getCell(col).fill = fill(COLORS.custom);
  });

  const t = ws.getRow(totalRow);
  t.getCell(1).value = "Udledning i alt (kg CO₂e)";
  const totals: [string, number][] = [
    ["O", sum("s1")],
    ["P", sum("s2")],
    ["Q", sum("s3")],
    ["R", grand],
  ];
  for (const [col, v] of totals) ws.getCell(`${col}${totalRow}`).value = { formula: `SUM(${col}${first}:${col}${last})`, result: v };
  ws.getCell(`S${totalRow}`).value = { formula: `IF(R${totalRow}=0,0,1)`, result: grand === 0 ? 0 : 1 };
  t.font = { bold: true };
  t.eachCell((c) => (c.fill = fill(COLORS.total)));

  // Produktoutput og PCF
  let r = totalRow + 2;
  const put = (label: string, value: ExcelJS.CellValue, note?: string, opts: { assumption?: boolean; fmt?: string } = {}) => {
    ws.getCell(`A${r}`).value = label;
    const c = ws.getCell(`B${r}`);
    c.value = value;
    if (opts.fmt) c.numFmt = opts.fmt;
    if (opts.assumption) c.fill = fill(COLORS.custom);
    if (typeof value === "number" || typeof value === "string") c.font = { color: { argb: COLORS.value } };
    if (note) ws.getCell(`C${r}`).value = note;
    return r++;
  };
  ws.getCell(`A${r}`).value = "Produktoutput og PCF";
  ws.getCell(`A${r}`).font = { bold: true, size: 12 };
  r++;
  put("Produkt", d.productName);
  const qRow = put("Produceret mængde", d.outputQuantity, d.outputNote ?? undefined, { fmt: "#,##0.00" });
  put("Enhed", d.outputUnit ?? "");
  const kgRow = put("kg pr. enhed", d.kgPerUnit, d.kgPerUnit === null ? "Ikke angivet i appen. Udfyld for at få PCF pr. kg." : undefined, { assumption: d.kgPerUnit === null, fmt: "#,##0.000" });
  const kg = d.outputQuantity !== null && d.kgPerUnit !== null ? d.outputQuantity * d.kgPerUnit : null;
  const kgTotal = put("Produceret mængde (kg)", { formula: `IF(AND(ISNUMBER(B${qRow}),ISNUMBER(B${kgRow})),B${qRow}*B${kgRow},"")`, result: kg ?? "" }, undefined, { fmt: "#,##0.00" });
  put("PCF (kg CO₂e pr. kg produkt)", { formula: `IF(ISNUMBER(B${kgTotal}),IF(B${kgTotal}=0,"",R${totalRow}/B${kgTotal}),"")`, result: kg ? grand / kg : "" }, "Udledning i alt / produceret mængde i kg", { fmt: "#,##0.000" });
  put(`PCF (kg CO₂e pr. ${d.outputUnit ?? "enhed"})`, { formula: `IF(AND(ISNUMBER(B${qRow}),B${qRow}<>0),R${totalRow}/B${qRow},"")`, result: d.outputQuantity ? grand / d.outputQuantity : "" }, "Udledning i alt / produceret mængde", { fmt: "#,##0.000" });
  put("Udledning i alt (ton CO₂e)", { formula: `R${totalRow}/1000`, result: grand / 1000 }, undefined, { fmt: "#,##0.000" });

  r++;
  ws.getCell(`A${r}`).value = "Afstemning med appen";
  ws.getCell(`A${r}`).font = { bold: true, size: 12 };
  r++;
  const appRow = put("I alt ifølge appen (ton CO₂e)", d.appTotalKg / 1000, "Summen beregnet i appen ved eksport", { fmt: "#,##0.000" });
  const sheetRow = put("I alt ifølge dette ark (ton CO₂e)", { formula: `R${totalRow}/1000`, result: grand / 1000 }, undefined, { fmt: "#,##0.000" });
  put("Forskel (ton CO₂e)", { formula: `B${sheetRow}-B${appRow}`, result: (grand - d.appTotalKg) / 1000 }, "Skal være 0. En forskel betyder, at arket er ændret efter eksporten.", { fmt: "#,##0.000" });

  r++;
  ws.getCell(`A${r++}`).value = "Forklaring";
  ws.getCell(`A${r - 1}`).font = { bold: true };
  const legend: [string, string | null][] = [
    ["Blå tekst: værdi fra appen", null],
    ["Sort tekst: formel", null],
    ["Gul: antagelse eller egen faktor, der bør kontrolleres", COLORS.custom],
    ["Orange række: linje uden faktor eller mængde (datahul, tæller som 0)", COLORS.gap],
  ];
  for (const [text, color] of legend) {
    const c = ws.getCell(`A${r++}`);
    c.value = text;
    if (color) c.fill = fill(color);
  }

  // Formater og bredder
  for (let n = first; n <= totalRow; n++) {
    for (const col of ["H", "J"]) ws.getCell(`${col}${n}`).numFmt = "#,##0.00";
    for (const col of ["K", "L", "M"]) ws.getCell(`${col}${n}`).numFmt = "0.000000";
    for (const col of ["O", "P", "Q", "R"]) ws.getCell(`${col}${n}`).numFmt = "#,##0.00";
    ws.getCell(`S${n}`).numFmt = "0.0%";
  }
  const widths = [44, 16, 22, 22, 20, 40, 9, 14, 22, 16, 13, 13, 13, 16, 16, 16, 16, 16, 10, 22, 44, 50];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: HEADERS.length } };
}

function gapNote(r: ExportRow) {
  if (r.factor === null) return "Datahul: linjen har ingen emissionsfaktor.";
  if (r.quantity === null) return "Datahul: faktor valgt, men ingen mængde angivet.";
  if (r.custom) return "Egen emissionsfaktor: kontrollér værdi og enhed.";
  return null;
}

function buildMethodology(wb: ExcelJS.Workbook, d: ExportData) {
  const ws = wb.addWorksheet("Metode");
  ws.getColumn(1).width = 32;
  ws.getColumn(2).width = 110;
  ws.getCell("A1").value = `PCF-metode, systemgrænse og kendte begrænsninger – ${d.productName}, ${d.year}`;
  ws.getCell("A1").font = { bold: true, size: 14 };

  const total = d.rows.reduce((a, r) => a + (r.quantity ?? 0) * ((r.scope1 ?? 0) + (r.scope2 ?? 0) + (r.scope3 ?? 0)), 0);
  const perUnit = d.outputQuantity ? total / d.outputQuantity : null;
  const perKg = perUnit !== null && d.kgPerUnit ? perUnit / d.kgPerUnit : null;
  const categories = [...new Set(d.rows.map((r) => r.category.toLowerCase()))];
  const libraries = [...new Set(d.rows.flatMap((r) => (r.factorSource ? [r.factorSource] : [])))];
  const countries = [...new Set(d.rows.flatMap((r) => (r.factorCountry ? [r.factorCountry] : [])))];
  const allocated = d.rows.filter((r) => r.allocation !== "Nej" && r.quantity !== null);
  const direct = d.rows.filter((r) => r.allocation === "Nej" && r.quantity !== null);
  const gaps = d.rows.filter((r) => r.factor === null || r.quantity === null);
  const custom = d.rows.filter((r) => r.custom);
  const list = (rows: ExportRow[]) => [...new Set(rows.map((r) => r.lineLabel))].join("; ");

  const items: [string, string][] = [
    [
      "PCF-værdi",
      perUnit === null
        ? `Udledning i alt ${da.format(total / 1000)} ton CO₂e. Produceret mængde er ikke angivet, så der er ingen værdi pr. enhed.`
        : `${da.format(perUnit)} kg CO₂e pr. ${d.outputUnit ?? "enhed"}${perKg !== null ? ` (${da.format(perKg)} kg CO₂e pr. kg)` : ""}. Baseret på ${da.format(total / 1000)} ton CO₂e og en produceret mængde på ${da.format(d.outputQuantity!)} ${d.outputUnit ?? ""}.`,
    ],
    ["Systemgrænse", `Foreløbig PCF fra vugge til port. Omfatter de kilder, der er registreret for ${d.productName} i procesflowet frem til fabriksporten: ${categories.join(", ") || "ingen"}.`],
    ["Metode", "Opbygget efter principperne i GHG Protocol Product Standard og ISO 14067. Ikke en tredjepartsverificeret LCA, EPD eller ISO 14067-undersøgelse."],
    ["Primærdata", `Produkt- og lokationsspecifikke aktivitetsdata registreret i Capana ESG for ${d.year}.`],
    ["Sekundærdata", `Emissionsfaktorer: ${libraries.join(", ") || "ingen"}.`],
    [
      "Fordeling",
      `${direct.length ? `Angivet direkte for produktet: ${list(direct)}.` : ""} ${allocated.length ? `Fordelt fra totaler (procent eller fordelingsnøgle): ${list(allocated)}.` : ""}`.trim() || "Ingen mængder angivet.",
    ],
    ["Dataår og geografi", `Aktivitetsdata vedrører ${d.year}. Emissionsfaktorernes geografi: ${countries.join(", ") || "ikke angivet"}.`],
    [
      "Kendte datahuller",
      [
        gaps.length ? `Ingen faktor eller mængde for: ${list(gaps)}.` : "Ingen linjer mangler faktor eller mængde.",
        custom.length ? `Egne emissionsfaktorer, der bør kontrolleres: ${list(custom)}.` : "",
        d.excluded.length ? `Udeladt i procesflowet: ${d.excluded.join("; ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    ],
    ["Dokumentation", `Eksport fra Capana ESG (${d.companyName}), dannet ${dateFmt.format(d.generatedAt)}. Ingen LCA-rapport, EPD, leverandørspecifik deklaration eller tredjepartsverifikation er vedlagt.`],
    ["Kreditering", d.attributions.join(". ") || "–"],
  ];
  items.forEach(([k, v], i) => {
    const row = ws.getRow(3 + i);
    row.values = [k, v];
    row.getCell(1).font = { bold: true };
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    row.getCell(1).alignment = { vertical: "top" };
  });
}

function buildData(wb: ExcelJS.Workbook, d: ExportData) {
  const ws = wb.addWorksheet("Data");
  const headers = [
    "Lokation",
    "Underlokation",
    "Komponent",
    "Kilde",
    "Emissionsfaktor",
    "Enhed",
    "Rapporteret mængde",
    "Fordeling",
    "Total før fordeling",
    "Scope 1-faktor (kg CO₂e/enhed)",
    "Scope 2-faktor (kg CO₂e/enhed)",
    "Scope 3-faktor (kg CO₂e/enhed)",
    "Resultat scope 1 (kg CO₂e)",
    "Resultat scope 2 (kg CO₂e)",
    "Resultat scope 3 (kg CO₂e)",
    "Resultat i alt (kg CO₂e)",
    "Faktortype",
    "Faktorland",
    "Faktor-ID",
    "Faktorbibliotek",
    "Biblioteksversion",
  ];
  const h = ws.getRow(1);
  h.values = headers;
  h.font = { bold: true, color: { argb: COLORS.headerText } };
  h.eachCell((c) => (c.fill = fill(COLORS.header)));
  d.rows.forEach((r, i) => {
    const q = r.quantity;
    const res = (f: number | null) => (q === null || f === null ? null : q * f);
    ws.getRow(2 + i).values = [
      r.site,
      r.inventory,
      r.component || null,
      r.source,
      r.factor,
      r.unit,
      q,
      r.allocation,
      r.totalBeforeAllocation,
      r.scope1,
      r.scope2,
      r.scope3,
      res(r.scope1),
      res(r.scope2),
      res(r.scope3),
      q === null ? null : (res(r.scope1) ?? 0) + (res(r.scope2) ?? 0) + (res(r.scope3) ?? 0),
      r.factor === null ? null : r.custom ? "Egen" : "Standard",
      r.factorCountry,
      r.factorRef,
      r.library,
      r.version,
    ];
  });
  headers.forEach((_, i) => (ws.getColumn(i + 1).width = i < 5 ? 24 : 16));
  const end = d.rows.length + 3;
  ws.getCell(`A${end}`).value = "Kreditering";
  ws.getCell(`A${end}`).font = { bold: true };
  d.attributions.forEach((a, i) => (ws.getCell(`A${end + 1 + i}`).value = a));
}
