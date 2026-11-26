/**
 * Scope 3 fra leverandørernes varer (rene funktioner).
 *
 * Hver vare er en lille PCF: årets indkøbte mængde (i varens enhed) × summen af varens faktorer, hvor hver
 * faktor har et antal faktorenheder pr. vareenhed (fx 2,5 kg stål pr. stk). Faktorens samlede værdi
 * (scope 1 + 2 + 3 i biblioteket) er indkøberens scope 3. Resultatet samles pr. gruppe, så rapporten
 * viser grupper og ikke de enkelte varer.
 */
import type { CalcIssue } from "./types";

export const UNGROUPED_LABEL = "Øvrige indkøbte varer";

export type Scope3ItemInput = {
  name: string;
  supplier: string;
  group: { id: string; name: string; category: number } | null;
  /** Indkøbt mængde i året; null = ikke købt/ikke angivet */
  quantity: number | null;
  /** amount: faktorenheder pr. vareenhed. kgPerUnit: kg CO2e pr. faktorenhed (null hvis faktoren mangler) */
  factors: { amount: number; kgPerUnit: number | null }[];
};

export type Scope3GroupTotal = { groupId: string | null; name: string; category: number; tCO2e: number; items: number };

/** kg CO2e pr. vareenhed, eller null hvis varen ikke har brugbare faktorer */
export function itemKgPerUnit(factors: Scope3ItemInput["factors"]) {
  const valid = factors.filter((f) => f.kgPerUnit !== null && Number.isFinite(f.amount));
  if (!valid.length) return null;
  return valid.reduce((s, f) => s + f.amount * f.kgPerUnit!, 0);
}

export function groupItemEmissions(items: Scope3ItemInput[]): { groups: Scope3GroupTotal[]; issues: CalcIssue[] } {
  const groups = new Map<string, Scope3GroupTotal>();
  const issues: CalcIssue[] = [];
  for (const it of items) {
    if (it.quantity === null || !Number.isFinite(it.quantity)) continue;
    const kg = itemKgPerUnit(it.factors);
    if (kg === null) {
      issues.push({ level: "missing", message: `Scope 3: varen “${it.name}” fra ${it.supplier} har en mængde, men ingen emissionsfaktor, og tælles ikke med.` });
      continue;
    }
    const key = it.group?.id ?? "";
    const g = groups.get(key) ?? { groupId: it.group?.id ?? null, name: it.group?.name ?? UNGROUPED_LABEL, category: it.group?.category ?? 1, tCO2e: 0, items: 0 };
    g.tCO2e += (it.quantity * kg) / 1000;
    g.items += 1;
    groups.set(key, g);
  }
  return { groups: [...groups.values()].sort((a, b) => a.category - b.category || a.name.localeCompare(b.name, "da")), issues };
}
