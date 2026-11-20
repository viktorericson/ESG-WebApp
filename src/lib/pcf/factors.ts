/**
 * Visning af emissionsfaktorer på tværs af de tre biblioteker og egne faktorer (rene funktioner).
 * Bibliotekerne blandes ikke i databasen; her oversættes de blot til samme visningsform.
 */
import type { PcfLibrary, PcfSource } from "@/generated/prisma/enums";
import { LIBRARY_LABELS } from "./factor-import";

export type FactorKind = PcfLibrary | "CUSTOM";

export const FACTOR_KIND_LABELS: Record<FactorKind, string> = { ...LIBRARY_LABELS, CUSTOM: "Egen faktor" };
export const FACTOR_KIND_SHORT: Record<FactorKind, string> = { KLIMAKOMPASSET: "KK", BR18: "BR18", BCD: "SKD", CUSTOM: "Egen" };

type KK = { id: string; key: string; year: number; country: string; mainCategory: string; category: string; parameter1: string | null; parameter2: string | null; unit: string; scope1: number; scope2: number; scope3: number };
type BR18 = { id: string; code: string; dataType: string; nameDk: string; a1a3: number; declaredFactor: number | null; declaredUnit: string | null; massFactor: number | null; massUnit: string | null };
type BCD = { id: string; code: string; country: string; nameDk: string; nameEn: string | null; categoryDk: string | null; total: number };
type Custom = { id: string; name: string; category: string | null; country: string | null; unit: string; scope1: number; scope2: number; scope3: number };

/** Faktor i fælles visningsform. Værdier er kg CO2e pr. `unit`. */
export type FactorView = {
  kind: FactorKind;
  id: string;
  title: string;
  subtitle: string;
  unit: string;
  country: string | null;
  ref: string;
  scope1: number;
  scope2: number;
  scope3: number;
  total: number;
};

const fmtNum = new Intl.NumberFormat("da-DK", { maximumSignificantDigits: 4 });
export const formatFactor = (n: number) => fmtNum.format(n);

export function viewKK(f: KK): FactorView {
  const title = [f.category, f.parameter1, f.parameter2].filter(Boolean).join(", ");
  return { kind: "KLIMAKOMPASSET", id: f.id, title, subtitle: `${f.mainCategory} · ${f.year}`, unit: f.unit, country: f.country || null, ref: f.key, scope1: f.scope1, scope2: f.scope2, scope3: f.scope3, total: f.scope1 + f.scope2 + f.scope3 };
}

/** BR18: A1–A3 pr. deklareret enhed, bogført som scope 3 (indkøbte varer) */
export function viewBR18(f: BR18): FactorView {
  const unit = f.declaredUnit ?? (f.massUnit?.split("/").pop() ?? "enhed");
  const perUnit = f.declaredFactor && f.declaredFactor !== 1 ? f.a1a3 / f.declaredFactor : f.a1a3;
  return { kind: "BR18", id: f.id, title: f.nameDk, subtitle: `${f.dataType} · A1–A3`, unit, country: null, ref: f.code, scope1: 0, scope2: 0, scope3: perUnit, total: perUnit };
}

/** Den Store Klimadatabase: kg CO2e pr. kg, bogført som scope 3 */
export function viewBCD(f: BCD): FactorView {
  return { kind: "BCD", id: f.id, title: f.nameDk, subtitle: [f.categoryDk, f.nameEn].filter(Boolean).join(" · "), unit: "kg", country: f.country, ref: `${f.code}-${f.country}`, scope1: 0, scope2: 0, scope3: f.total, total: f.total };
}

export function viewCustom(f: Custom): FactorView {
  return { kind: "CUSTOM", id: f.id, title: f.name, subtitle: f.category ?? "Egen faktor", unit: f.unit, country: f.country, ref: "", scope1: f.scope1, scope2: f.scope2, scope3: f.scope3, total: f.scope1 + f.scope2 + f.scope3 };
}

/** Tildeling med netop én faktor-relation → visning */
export function viewAssignment(a: { kkFactor: KK | null; br18Factor: BR18 | null; bcdFactor: BCD | null; customFactor: Custom | null }): FactorView | null {
  if (a.kkFactor) return viewKK(a.kkFactor);
  if (a.br18Factor) return viewBR18(a.br18Factor);
  if (a.bcdFactor) return viewBCD(a.bcdFactor);
  if (a.customFactor) return viewCustom(a.customFactor);
  return null;
}

/** Forslag til søgning og bibliotek ud fra linjens kilde */
export const SOURCE_SEARCH_HINT: Record<PcfSource, { q: string; library: FactorKind }> = {
  ELECTRICITY: { q: "Elektricitet", library: "KLIMAKOMPASSET" },
  HEATING: { q: "Varme", library: "KLIMAKOMPASSET" },
  MATERIAL: { q: "", library: "KLIMAKOMPASSET" },
  PROCESS_EMISSION: { q: "", library: "CUSTOM" },
  SOLD_PRODUCTS: { q: "", library: "KLIMAKOMPASSET" },
  TRANSPORT_EXTERNAL: { q: "Varetransport", library: "KLIMAKOMPASSET" },
  TRANSPORT_INTERNAL: { q: "Drivmiddel", library: "KLIMAKOMPASSET" },
  WASTE: { q: "affald", library: "KLIMAKOMPASSET" },
  WASTE_WATER: { q: "Spildevand", library: "KLIMAKOMPASSET" },
  WATER: { q: "Vand", library: "KLIMAKOMPASSET" },
};

/** Søgeord → ord, der alle skal forekomme (ét af felterne pr. ord) */
export function searchTerms(q: string) {
  return q
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[%_\\]/g, ""))
    .filter((t) => t.length > 0)
    .slice(0, 6);
}
