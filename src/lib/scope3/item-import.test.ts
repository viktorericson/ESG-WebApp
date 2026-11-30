import { describe, expect, it } from "vitest";
import { cellNumber, columnLabels, columnLetter, guessMapping, nextWorkspaceName, parseCsv, planImport, uniqueName, workspaceNameFromFile, type Cell, type ImportMapping } from "./item-import";

const rows: Cell[][] = [
  ["Varenummer", "Varenavn", "Enhed", "Antal", "Varegruppe"],
  ["1001", "Bølgepapkasse 40x30", "stk", 500, "Emballage"],
  ["1002", "Strækfilm", "kg", "1.250,5", "Emballage"],
  ["1001", "bølgepapkasse 40x30", "stk", 250, null],
  ["1003", "Palle", null, 10, "Transportmateriel"],
  ["1004", null, "stk", 3, null],
  ["1005", "Lim", "kg", "ca. 4", null],
  [null, null, null, null, null],
];

const mapping: ImportMapping = { headerRow: 0, name: 1, unit: 2, unitDefault: "stk", quantity: 3, group: 4 };

describe("guessMapping", () => {
  it("finder kolonnerne ud fra danske overskrifter", () => {
    expect(guessMapping(rows)).toEqual(mapping);
  });

  it("finder overskrifterne under et rapporthoved", () => {
    const report: Cell[][] = [
      ["Nummer", "Navn", "Debitorfiltre", "Nummer: 50040601"],
      ["50040601", "Vinhandel.dk ApS", "Værdipostfiltre", "Bogføringsdato: 30-09-25..30-06-26"],
      ["Varenr.", "Beskrivelse", "Faktureret antal", "Basisenhed", "Salgsbeløb (faktisk)"],
      ["71084945", "Bolsjer, rabarber rox 8x80g", 3, "KRT", 270.4],
    ];
    const m = guessMapping(report);
    expect(m).toMatchObject({ headerRow: 2, name: 1, quantity: 2, unit: 3, group: null });
    const plan = planImport(report, m, [], []);
    expect(plan.lines).toEqual([expect.objectContaining({ name: "Bolsjer, rabarber rox 8x80g", unit: "KRT", quantity: 3 })]);
    expect(plan.skipped).toEqual([]);
  });

  it("ser en første række med tal som data", () => {
    const m = guessMapping([["Skrue", 100], ["Møtrik", 50]]);
    expect(m.headerRow).toBeNull();
    expect(m.name).toBe(0);
  });
});

describe("planImport", () => {
  const plan = planImport(rows, mapping, [{ id: "eksisterende", name: "Strækfilm" }], [{ name: "emballage" }]);

  it("lægger rækker med samme navn sammen og summerer mængden", () => {
    const kasse = plan.lines.find((l) => l.name === "Bølgepapkasse 40x30");
    expect(kasse).toMatchObject({ quantity: 750, unit: "stk", group: "Emballage", rows: 2, existingId: null });
  });

  it("læser danske tal og kobler eksisterende varer på navn", () => {
    expect(plan.lines.find((l) => l.name === "Strækfilm")).toMatchObject({ quantity: 1250.5, existingId: "eksisterende" });
  });

  it("bruger standardenheden, når cellen er tom", () => {
    expect(plan.lines.find((l) => l.name === "Palle")?.unit).toBe("stk");
  });

  it("springer rækker uden navn og med ugyldig mængde over med en begrundelse", () => {
    expect(plan.skipped).toEqual([
      { row: 6, reason: "Intet varenavn" },
      { row: 7, reason: 'Mængden "ca. 4" er ikke et tal på 0 eller derover' },
    ]);
    expect(plan.lines).toHaveLength(3);
  });

  it("finder nye varegrupper uden at gentage eksisterende", () => {
    expect(plan.newGroups).toEqual(["Transportmateriel"]);
  });

  it("lader mængden være tom, når der ikke er valgt en mængdekolonne", () => {
    const p = planImport(rows, { ...mapping, quantity: null }, [], []);
    expect(p.lines.every((l) => l.quantity === null)).toBe(true);
  });
});

describe("hjælpere", () => {
  it("cellNumber", () => {
    expect(cellNumber(12)).toBe(12);
    expect(cellNumber("1.234,50 kr.")).toBe(1234.5);
    expect(cellNumber("")).toBeNull();
    expect(cellNumber("abc")).toBeNaN();
  });

  it("kolonnenavne og bogstaver", () => {
    expect(columnLetter(0)).toBe("A");
    expect(columnLetter(26)).toBe("AA");
    expect(columnLabels([["Navn", null]], 0)).toEqual(["Navn", "Kolonne B"]);
    expect(columnLabels([["Navn", null]], null)).toEqual(["Kolonne A", "Kolonne B"]);
  });

  it("parseCsv med semikolon, citationstegn og BOM", () => {
    expect(parseCsv('﻿Varenavn;Antal\r\n"Kasse; stor";"1.000,5"\n\nLim;4\n')).toEqual([
      ["Varenavn", "Antal"],
      ["Kasse; stor", "1.000,5"],
      ["Lim", "4"],
    ]);
  });
});

describe("workspace-navne", () => {
  it("bruger filnavnet uden endelse", () => {
    expect(workspaceNameFromFile("Vinhandel. dk ApS Bagsværd 30092025..30062026.xlsx")).toBe("Vinhandel. dk ApS Bagsværd 30092025..30062026");
    expect(workspaceNameFromFile(".xlsx")).toBe("Workspace");
  });

  it("finder et ledigt navn", () => {
    expect(uniqueName("Liste", ["Andet"])).toBe("Liste");
    expect(uniqueName("Liste", ["liste", "Liste (2)"])).toBe("Liste (3)");
    expect(nextWorkspaceName(["Workspace 1"])).toBe("Workspace 2");
    expect(nextWorkspaceName(["Workspace 2", "x"])).toBe("Workspace 3");
  });
});
