import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildPcfWorkbook, exportFileName, safeFileName, type ExportData, type ExportRow } from "./export";

const row = (x: Partial<ExportRow>): ExportRow => ({
  lineLabel: "Linje",
  category: "Råvare",
  site: "Produktion & Lager",
  inventory: "Produktion AluPAC",
  component: "",
  source: "Materiale",
  factor: "Materialer, Øvrige, Kemikalier",
  factorKind: "KLIMAKOMPASSET",
  factorRef: "Indkøb_Materialer_Øvrige_Kemikalier_Danmark_Ton",
  factorCountry: "Danmark",
  factorSource: "Klimakompasset 2025",
  library: "Klimakompasset",
  version: "2024 v5",
  unit: "Ton",
  scope1: 0,
  scope2: 0,
  scope3: 2775.4031,
  quantity: 385,
  allocation: "Nej",
  totalBeforeAllocation: null,
  note: null,
  custom: false,
  ...x,
});

const data: ExportData = {
  companyName: "Alumichem",
  cvr: "70895528",
  productName: "AluPAC",
  year: 2025,
  outputQuantity: 1416.1,
  outputUnit: "ton",
  kgPerUnit: 1000,
  outputNote: "Summen af kendte input",
  generatedAt: new Date("2026-11-20T10:00:00Z"),
  generatedBy: "test@example.test",
  rows: [
    row({ lineLabel: "Trihydrat: Materiale", component: "Trihydrat" }),
    row({ lineLabel: "El", category: "Energi", source: "El", factor: "Elektricitet, Miljødeklaration", unit: "kWh", scope2: 0.019242, scope3: 0.0543725, quantity: 17772.06, allocation: 'Ja – nøgle "Masseandel" (11,66 %)', totalBeforeAllocation: 152405 }),
    row({ lineLabel: "Affald: Deponeret", category: "Affald", factor: "Deponeret affald", factorKind: "CUSTOM", custom: true, scope3: 520.53, quantity: 4.96 }),
    row({ lineLabel: "Emballage AluPAC: Materiale", category: "Emballage", quantity: null }),
    row({ lineLabel: "Saltsyre mix: Transport, intern", category: "Intern transport", factor: null, factorKind: null, unit: null, scope1: null, scope2: null, scope3: null, quantity: null, allocation: "–" }),
  ],
  excluded: ["Produktion & Lager | Produktion AluPAC | Spildevand"],
  appTotalKg: 385 * 2775.4031 + 17772.06 * (0.019242 + 0.0543725) + 4.96 * 520.53,
  attributions: ["Klimakompassets emissionsfaktorer, Energistyrelsen", "Den Store Klimadatabase, CONCITO, licens CC BY 4.0"],
};

describe("PCF Excel-eksport", () => {
  it("har de tre ark som Qlik-eksporten", () => {
    expect(buildPcfWorkbook(data).worksheets.map((w) => w.name)).toEqual(["PCF-beregning", "Metode", "Data"]);
  });

  it("bruger formler pr. række og i totalen", async () => {
    // Gem og læs igen, så vi tester den rigtige fil
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildPcfWorkbook(data).xlsx.writeBuffer());
    const ws = wb.getWorksheet("PCF-beregning")!;
    expect(ws.getCell("A4").value).toBe("Linje");
    expect(ws.getCell("H5").value).toBe(385);
    expect(ws.getCell("M5").value).toBe(2775.4031);
    expect((ws.getCell("Q5").value as { formula: string }).formula).toBe("IF(ISNUMBER($H5),$H5*N(M5),0)");
    expect((ws.getCell("R5").value as { formula: string }).formula).toBe("SUM(O5:Q5)");
    // 5 rækker (5–9), tom række, total i række 11
    expect(ws.getCell("A11").value).toBe("Udledning i alt (kg CO₂e)");
    expect((ws.getCell("R11").value as { formula: string }).formula).toBe("SUM(R5:R9)");
    expect((ws.getCell("S5").value as { formula: string }).formula).toBe("IF($R$11=0,0,R5/$R$11)");
  });

  it("markerer datahuller og egne faktorer", async () => {
    const ws = buildPcfWorkbook(data).getWorksheet("PCF-beregning")!;
    const argb = (c: string) => ((ws.getCell(c).fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb ?? null);
    expect(argb("A8")).toBe("FFFCE4D6"); // emballage uden mængde
    expect(argb("A9")).toBe("FFFCE4D6"); // transport uden faktor
    expect(ws.getCell("F9").value).toBe("Ingen emissionsfaktor");
    expect(String(ws.getCell("V9").value)).toMatch(/Datahul/);
    expect(argb("M7")).toBe("FFFFF2CC"); // egen faktor
    expect(argb("A5")).toBeNull();
  });

  it("har produktoutput, PCF-formler og afstemning", () => {
    const ws = buildPcfWorkbook(data).getWorksheet("PCF-beregning")!;
    const labels: Record<string, ExcelJS.CellValue> = {};
    ws.eachRow((r) => {
      const a = r.getCell(1).value;
      if (typeof a === "string") labels[a] = r.getCell(2).value;
    });
    expect(labels["Produceret mængde"]).toBe(1416.1);
    expect(labels["kg pr. enhed"]).toBe(1000);
    expect((labels["PCF (kg CO₂e pr. ton)"] as { formula: string }).formula).toMatch(/R11\/B\d+/);
    expect(labels["I alt ifølge appen (ton CO₂e)"]).toBeCloseTo(data.appTotalKg / 1000, 6);
  });

  it("skriver metode med datahuller, egne faktorer og udeladte linjer", () => {
    const ws = buildPcfWorkbook(data).getWorksheet("Metode")!;
    const text = (k: string) => {
      let v = "";
      ws.eachRow((r) => {
        if (r.getCell(1).value === k) v = String(r.getCell(2).value);
      });
      return v;
    };
    expect(text("PCF-værdi")).toMatch(/kg CO₂e pr\. ton/);
    expect(text("Kendte datahuller")).toMatch(/Emballage AluPAC: Materiale/);
    expect(text("Kendte datahuller")).toMatch(/Saltsyre mix: Transport, intern/);
    expect(text("Kendte datahuller")).toMatch(/Egne emissionsfaktorer.*Affald: Deponeret/);
    expect(text("Kendte datahuller")).toMatch(/Udeladt i procesflowet: .*Spildevand/);
    expect(text("Fordeling")).toMatch(/Fordelt fra totaler.*El/);
    expect(text("Kreditering")).toMatch(/CC BY 4\.0/);
  });

  it("data-arket har rådata og kreditering", () => {
    const ws = buildPcfWorkbook(data).getWorksheet("Data")!;
    expect(ws.getCell("Q2").value).toBe("Standard");
    expect(ws.getCell("Q4").value).toBe("Egen");
    expect(ws.getCell("P2").value).toBeCloseTo(385 * 2775.4031, 4);
    expect(ws.getCell("A8").value).toBe("Kreditering");
  });

  it("gemmer beregnede resultater i formelcellerne", async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildPcfWorkbook(data).xlsx.writeBuffer());
    const ws = wb.getWorksheet("PCF-beregning")!;
    const result = (c: string) => (ws.getCell(c).value as { result?: number }).result;
    expect(result("R5")).toBeCloseTo(385 * 2775.4031, 4);
    expect(result("R11")).toBeCloseTo(data.appTotalKg, 4);
    let diff: number | undefined;
    ws.eachRow((r) => {
      // ExcelJS udelader et resultat på præcis 0
      if (r.getCell(1).value === "Forskel (ton CO₂e)") diff = (r.getCell(2).value as { result?: number }).result ?? 0;
    });
    expect(diff).toBeCloseTo(0, 9);
  });

  it("laver et sikkert filnavn", () => {
    expect(exportFileName(data)).toBe("PCF_AluPAC_2025.xlsx");
    expect(safeFileName('Saltsyre "mix" / 30%')).toBe("Saltsyre_mix_30");
    expect(safeFileName("Æble & ål")).toBe("Æble_ål");
  });
});
