import { describe, expect, it } from "vitest";
import { calcScope3 } from "./scope3";
import { consolidate } from "./consolidate";
import { calcCompany } from "./company";
import { groupItemEmissions, UNGROUPED_LABEL, type Scope3ItemInput } from "./scope3-items";

const item = (over: Partial<Scope3ItemInput>): Scope3ItemInput => ({
  name: "Vare",
  supplier: "Leverandør",
  group: null,
  quantity: null,
  factors: [],
  ...over,
});

describe("scope 3-varer", () => {
  it("summerer varer pr. gruppe: mængde × Σ(faktorenheder pr. vareenhed × faktor)", () => {
    const steel = { id: "g1", name: "Stålkomponenter", category: 1 };
    const r = groupItemEmissions([
      // 100 stk à 2 kg stål (2,5 kg CO2e/kg) + 0,5 kg plast (3 kg CO2e/kg) = 100 × 6,5 = 650 kg
      item({ name: "Beslag", group: steel, quantity: 100, factors: [{ amount: 2, kgPerUnit: 2.5 }, { amount: 0.5, kgPerUnit: 3 }] }),
      item({ name: "Skruer", group: steel, quantity: 1000, factors: [{ amount: 0.01, kgPerUnit: 2.5 }] }),
      item({ name: "Fragt", group: { id: "g2", name: "Transport", category: 4 }, quantity: 2000, factors: [{ amount: 1, kgPerUnit: 0.1 }] }),
    ]);
    expect(r.groups).toHaveLength(2);
    const s = r.groups.find((g) => g.name === "Stålkomponenter")!;
    expect(s.category).toBe(1);
    expect(s.tCO2e).toBeCloseTo(0.65 + 0.025);
    expect(s.items).toBe(2);
    expect(r.groups.find((g) => g.name === "Transport")!.tCO2e).toBeCloseTo(0.2);
    expect(r.issues).toEqual([]);
  });

  it("lægger varer uden gruppe i kategori 1 og springer varer uden mængde over", () => {
    const r = groupItemEmissions([item({ quantity: 10, factors: [{ amount: 1, kgPerUnit: 100 }] }), item({ name: "Ikke købt i år", factors: [{ amount: 1, kgPerUnit: 5 }] })]);
    expect(r.groups).toEqual([{ groupId: null, name: UNGROUPED_LABEL, category: 1, tCO2e: 1, items: 1 }]);
  });

  it("melder varer med mængde, men uden faktor", () => {
    const r = groupItemEmissions([item({ name: "Kasser", supplier: "Pap A/S", quantity: 5 })]);
    expect(r.groups).toEqual([]);
    expect(r.issues[0].message).toContain("Kasser");
    expect(r.issues[0].message).toContain("Pap A/S");
  });

  it("indgår i scope 3 som linjer pr. gruppe, når selskabet opgør scope 3", () => {
    const groups = [{ groupId: "g1", name: "Emballage", category: 1, tCO2e: 4, items: 3 }];
    const r = calcScope3({ includeScope3: "yes", cat1: "RELEVANT" }, () => undefined, 0, groups);
    expect(r.totalT).toBe(4);
    expect(r.byCategory[1]).toBe(4);
    expect(r.groups).toEqual([{ category: 1, name: "Emballage", tCO2e: 4 }]);
    expect(r.issues).toEqual([]);

    const off = calcScope3({ includeScope3: "no" }, () => undefined, 0, groups);
    expect(off.totalT).toBe(0);
  });

  it("samler samme gruppe på tværs af selskaber ved konsolidering", () => {
    const company = (t: number) =>
      calcCompany({ modules: { scope3: { includeScope3: "yes" } }, locations: [], scope3Groups: [{ groupId: "g1", name: "Emballage", category: 1, tCO2e: t, items: 1 }] }, () => undefined);
    const g = consolidate(
      [
        { companyId: "a", name: "A", result: company(2) },
        { companyId: "b", name: "B", result: company(3) },
      ],
      { reportingCompanyId: "a", consolidatedTurnover: null },
    );
    expect(g.scope3.groups).toEqual([{ category: 1, name: "Emballage", tCO2e: 5 }]);
    expect(g.scope3.totalT).toBe(5);
  });
});
