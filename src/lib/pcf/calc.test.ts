import { describe, expect, it } from "vitest";
import { calculatePcf, convertUnit, keyShare, normalizeUnit, reportedQuantity, valueKey, type AllocationKey, type CalcFactor, type CalcLine, type LineValueInput } from "./calc";

const f = (id: string, unit: string, s1: number, s2: number, s3: number): CalcFactor => ({ assignmentId: id, title: id, unit, kind: "KLIMAKOMPASSET", scope1: s1, scope2: s2, scope3: s3, source: "KK", ref: id });

describe("enheder", () => {
  it("normaliserer", () => {
    expect(normalizeUnit("Ton")).toBe("ton");
    expect(normalizeUnit("m³")).toBe("m3");
    expect(normalizeUnit("Liter")).toBe("l");
    expect(normalizeUnit(null)).toBeNull();
  });
  it("omregner inden for samme slags", () => {
    expect(convertUnit(152.405, "MWh", "kWh")).toBeCloseTo(152405);
    expect(convertUnit(3.6, "GJ", "kWh")).toBeCloseTo(1000);
    expect(convertUnit(42500, "kg", "Ton")).toBeCloseTo(42.5);
    expect(convertUnit(128.1, "m3", "L")).toBeCloseTo(128100);
    expect(convertUnit(1, "kWh", "kg")).toBeNull();
    expect(convertUnit(1, "fjong", "kg")).toBeNull();
  });
});

describe("fordeling", () => {
  // Alumichem: AluPAC er 1.416,10 ton af en samlet produktion på 12.142 ton (11,66 %)
  const mass: AllocationKey = { id: "k1", name: "Masseandel", productValue: 1416.1, totalValue: 12142 };
  const keys = new Map([[mass.id, mass]]);

  it("beregner andel", () => {
    expect(keyShare(mass)).toBeCloseTo(0.11663, 4);
    expect(keyShare({ ...mass, totalValue: 0 })).toBe(0);
  });

  it("direkte, procent og nøgle", () => {
    const v = (x: Partial<LineValueInput>): LineValueInput => ({ method: "DIRECT", quantity: null, total: null, percent: null, keyId: null, ...x });
    expect(reportedQuantity(v({ quantity: 385 }), keys)).toBe(385);
    expect(reportedQuantity(v({ method: "PERCENT", total: 152405, percent: 11.66 }), keys)).toBeCloseTo(17770.42, 1);
    expect(reportedQuantity(v({ method: "KEY", total: 152405, keyId: "k1" }), keys)).toBeCloseTo(17775.1, 0);
    expect(reportedQuantity(v({ method: "KEY", total: 152405, keyId: "mangler" }), keys)).toBeNull();
    expect(reportedQuantity(v({ method: "PERCENT", total: 152405 }), keys)).toBeNull();
    expect(reportedQuantity(undefined, keys)).toBeNull();
  });
});

describe("calculatePcf – Alumichem AluPAC 2025 (Qlik-eksportens tal)", () => {
  // Faktorer i kg CO2e pr. enhed (Klimakompasset 2025)
  const lines: CalcLine[] = [
    { key: "salt", label: "Saltsyre mix | Materiale", include: true, factors: [f("salt-mat", "Ton", 0, 0, 2775.4031)] },
    { key: "tri", label: "Trihydrat | Materiale", include: true, factors: [f("tri-mat", "Ton", 0, 0, 2775.4031)] },
    { key: "heat", label: "Varme", include: true, factors: [f("gas", "m3", 1.1010189, 0, 0.2590542)] },
    { key: "el", label: "El", include: true, factors: [f("el", "kWh", 0, 0.0192420, 0.0543725)] },
    { key: "water", label: "Vand", include: true, factors: [f("water", "L", 0, 0, 0.00076782235)] },
    { key: "emb", label: "Emballage | Materiale", include: true, factors: [f("emb", "Ton", 0, 0, 3255.93)] },
    { key: "belt", label: "Saltsyre mix | Transport, intern", include: true, factors: [] },
    { key: "off", label: "Udeladt", include: false, factors: [f("off", "kg", 999, 0, 0)] },
  ];
  const values = new Map<string, LineValueInput>([
    [valueKey("salt", "salt-mat"), { method: "DIRECT", quantity: 903, total: null, percent: null, keyId: null }],
    [valueKey("tri", "tri-mat"), { method: "DIRECT", quantity: 385, total: null, percent: null, keyId: null }],
    [valueKey("heat", "gas"), { method: "DIRECT", quantity: 233.8, total: null, percent: null, keyId: null }],
    [valueKey("el", "el"), { method: "DIRECT", quantity: 17772.06, total: null, percent: null, keyId: null }],
    [valueKey("water", "water"), { method: "DIRECT", quantity: 128100, total: null, percent: null, keyId: null }],
    [valueKey("off", "off"), { method: "DIRECT", quantity: 1000, total: null, percent: null, keyId: null }],
  ]);

  const r = calculatePcf(lines, values, new Map(), { quantity: 1416.1, kgPerUnit: 1000 });

  it("matcher Qlik-eksportens resultater pr. linje", () => {
    const row = (k: string) => r.rows.find((x) => x.lineKey === k)!;
    expect(row("salt").total).toBeCloseTo(2506188.999, 0);
    expect(row("tri").total).toBeCloseTo(1068530.19, 0);
    expect(row("heat").s1).toBeCloseTo(257.418, 1);
    expect(row("heat").s3).toBeCloseTo(60.567, 1);
    expect(row("el").s2).toBeCloseTo(341.97, 1);
    expect(row("el").s3).toBeCloseTo(966.31, 1);
    expect(row("water").total).toBeCloseTo(98.358, 2);
  });

  it("udeladte linjer tæller ikke med, og datahuller listes", () => {
    expect(r.rows.some((x) => x.lineKey === "off")).toBe(false);
    expect(r.gaps.map((g) => [g.lineKey, g.status])).toEqual([
      ["emb", "no-quantity"],
      ["belt", "no-factor"],
    ]);
  });

  it("summerer scopes og beregner PCF pr. enhed og pr. kg", () => {
    expect(r.s1).toBeCloseTo(257.418, 1);
    expect(r.s2).toBeCloseTo(341.97, 1);
    expect(r.total).toBeCloseTo(2506188.999 + 1068530.19 + 317.985 + 1308.28 + 98.358, -1);
    expect(r.perUnit!).toBeCloseTo(r.total / 1416.1, 6);
    expect(r.perKg!).toBeCloseTo(r.total / 1416100, 9);
  });

  it("giver ingen PCF uden produceret mængde", () => {
    const x = calculatePcf(lines, values, new Map(), { quantity: null, kgPerUnit: null });
    expect(x.perUnit).toBeNull();
    expect(x.perKg).toBeNull();
    expect(x.total).toBeGreaterThan(0);
  });
});
