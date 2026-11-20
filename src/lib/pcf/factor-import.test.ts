import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { number, parseBCD, parseBR18, parseKlimakompasset, text } from "./factor-import";
import { searchTerms, viewBCD, viewBR18, viewKK } from "./factors";

function kkWorkbook() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("2025v6");
  ws.getRow(10).values = [null, "Nøgle", "Hovedkategori", "Kategori", "Parameter 1", "Parameter 2", "Enhed", "Scope 1", "Scope 2", "Scope 3", "Udenfor", "Land", "Kilde"];
  ws.getRow(11).values = [null, "Energi&Processer_Elektricitet_Miljødeklaration_Danmark_kWh", "Energi & Processer", "Elektricitet", null, "Miljødeklaration", "kWh", 0, 0.0192, 0.0544, 0, "Danmark", "Energinet"];
  ws.getRow(12).values = [null, "Affald&genbrug_Deponi_UK_Ton", "Affald & genbrug", "Deponi", "Blandet", null, "Ton", 0, 0, 520.53, 0, "UK", null];
  // Dublet af nøgle i samme ark springes over
  ws.getRow(13).values = [null, "Affald&genbrug_Deponi_UK_Ton", "x", "x", null, null, "Ton", 1, 1, 1, 0, "UK", null];
  wb.addWorksheet("Introduktion");
  return wb;
}

describe("Klimakompasset", () => {
  it("læser alle lande og år fra arknavnet", () => {
    const rows = parseKlimakompasset(kkWorkbook());
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ year: 2025, country: "Danmark", category: "Elektricitet", parameter2: "Miljødeklaration", unit: "kWh", scope2: 0.0192, scope3: 0.0544 });
    expect(rows[1]).toMatchObject({ country: "UK", scope3: 520.53 });
  });

  it("afviser en forkert fil", () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Ark1");
    expect(() => parseKlimakompasset(wb)).toThrow(/Ingen faktorer/);
  });

  it("viser titel, total og år", () => {
    const v = viewKK({ id: "1", ...parseKlimakompasset(kkWorkbook())[0] });
    expect(v.title).toBe("Elektricitet, Miljødeklaration");
    expect(v.total).toBeCloseTo(0.0736);
    expect(v.subtitle).toBe("Energi & Processer · 2025");
  });
});

describe("BR18 Tabel 7", () => {
  function wb() {
    const w = new ExcelJS.Workbook();
    const ws = w.addWorksheet("Sheet1");
    ws.getRow(1).values = [
      "Sorterings ID",
      "Data type",
      "Navn DE/ENG",
      "Navn DK",
      "Global Opvarmning, modul A1-A3",
      "Global Opvarmning, modul C3",
      "Global Opvarmning, modul C4",
      "Global Opvarmning, modul D",
      "Deklareret faktor (FU)",
      "Deklareret enhed (FU)",
      "Masse faktor",
      "Masse enhed",
      "Url (link)",
      "Kommentar",
    ];
    ws.getRow(2).values = ["#B1425", "Branche data", "-", "Fabriksbeton (C20/25 SCC)", 215, 6.94, 5.13, -4.74, 1, "m³", 2212, "kg/m³", { text: "https://epd", hyperlink: "https://epd" }];
    ws.getRow(3).values = ["#S0001", "Standardværdi", "-", "Enfamiliehuse, afløb", 0.008, 0.012, 0, -0.01, null, null, 0.031, "kg/m²"];
    ws.getRow(4).values = ["#X", "Generisk data", "-", null, 1];
    return w;
  }

  it("læser kolonnerne ud fra overskrifterne", () => {
    const rows = parseBR18(wb());
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ code: "#B1425", nameOrig: null, a1a3: 215, d: -4.74, declaredUnit: "m³", url: "https://epd" });
    expect(rows[1]).toMatchObject({ code: "#S0001", declaredUnit: null, massUnit: "kg/m²" });
  });

  it("bruger A1–A3 pr. deklareret enhed som scope 3", () => {
    const [beton, std] = parseBR18(wb());
    const v = viewBR18({ id: "b", ...beton });
    expect(v).toMatchObject({ unit: "m³", scope3: 215, total: 215, scope1: 0 });
    expect(viewBR18({ id: "s", ...std }).unit).toBe("m²");
  });
});

describe("Den Store Klimadatabase", () => {
  function wb() {
    const w = new ExcelJS.Workbook();
    const dk = w.addWorksheet("DK");
    dk.getRow(1).values = ["ID_Ra", "Navn", "DSK Kategori", "Produkt", "Kategori", "Total kg CO2e/kg", "Landbrug", "ILUC", "Forarbejdning", "Emballage", "Transport", "Detail"];
    dk.getRow(2).values = ["Ra00001", "Peberfrugt, rød, rå", "Grøntsager", "Peberfrugt", "Grøntsager og grøntsagsprodukter", 1.0712, 0.6095, 0.0366, 0, 0.1403, 0.2785, 0.0063];
    const es = w.addWorksheet("ES");
    es.getRow(1).values = ["ID_Ra", "Navn", "DSK Kategori", "Name", "Category", "Total kg CO2-eq/kg", "Agriculture", "iLUC", "Food processing", "Packaging", "Transport", "Retail"];
    es.getRow(2).values = ["Ra00001", "Peberfrugt, rød, rå", "Grøntsager", "Pepper, sweet, red, raw", "Vegetables", 0.4224, 0.2442];
    es.getRow(3).values = ["Ra00006", "Græskar, rå", "Grøntsager", "Pumpkin, raw", "Vegetables", null];
    return w;
  }

  it("læser alle landeark og springer tomme værdier over", () => {
    const rows = parseBCD(wb());
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ country: "DK", code: "Ra00001", nameEn: null, total: 1.0712, agriculture: 0.6095, retail: 0.0063 });
    expect(rows[1]).toMatchObject({ country: "ES", nameEn: "Pepper, sweet, red, raw", category: "Vegetables", total: 0.4224, transport: 0 });
  });

  it("viser kg CO2e pr. kg som scope 3", () => {
    const v = viewBCD({ id: "x", ...parseBCD(wb())[0] });
    expect(v).toMatchObject({ unit: "kg", scope3: 1.0712, country: "DK", ref: "Ra00001-DK" });
  });
});

describe("hjælpere", () => {
  it("læser tal og tekst fra celler", () => {
    expect(number("0,25")).toBe(0.25);
    expect(number({ result: 3 })).toBe(3);
    expect(number("")).toBeNull();
    expect(number("abc")).toBeNull();
    expect(text("  a  b ")).toBe("a b");
    expect(text("-")).toBeNull();
    expect(text({ richText: [{ text: "x" }, { text: "y" }] })).toBe("xy");
  });

  it("deler søgning op i ord og fjerner jokertegn", () => {
    expect(searchTerms("  el  %miljø_ ")).toEqual(["el", "miljø"]);
    expect(searchTerms("")).toEqual([]);
  });
});
