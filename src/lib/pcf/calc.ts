/**
 * PCF-beregning (rene funktioner). Mængder angives i faktorens enhed; faktorer er kg CO2e pr. enhed.
 *
 *   rapporteret mængde = mængde                              (DIRECT)
 *                      = total × procent / 100               (PERCENT)
 *                      = total × nøglens produktværdi / total (KEY)
 *   resultat (kg CO2e) = rapporteret mængde × faktor pr. scope
 *   PCF                = sum af resultater / produceret mængde
 */
import type { PcfAllocationMethod } from "@/generated/prisma/enums";

// ---------- Enheder ----------

type UnitDef = { dim: "energy" | "mass" | "volume" | "count" | "distance"; toBase: number };

const UNITS: Record<string, UnitDef> = {
  kwh: { dim: "energy", toBase: 1 },
  mwh: { dim: "energy", toBase: 1000 },
  gwh: { dim: "energy", toBase: 1_000_000 },
  gj: { dim: "energy", toBase: 1000 / 3.6 },
  mj: { dim: "energy", toBase: 1 / 3.6 },
  g: { dim: "mass", toBase: 0.001 },
  kg: { dim: "mass", toBase: 1 },
  ton: { dim: "mass", toBase: 1000 },
  l: { dim: "volume", toBase: 1 },
  m3: { dim: "volume", toBase: 1000 },
  km: { dim: "distance", toBase: 1 },
  stk: { dim: "count", toBase: 1 },
};

/** Normaliserer en enhed: "Ton", "t", "tons" → "ton"; "m³", "Nm3" → "m3"; "liter" → "l" */
export function normalizeUnit(u: string | null | undefined): string | null {
  if (!u) return null;
  const s = u.trim().toLowerCase().replace("³", "3").replace(/\.$/, "");
  const map: Record<string, string> = { t: "ton", tons: "ton", tonne: "ton", tonnes: "ton", liter: "l", litre: "l", ltr: "l", nm3: "m3", "m^3": "m3", kilo: "kg", stk: "stk", styk: "stk", pcs: "stk" };
  const n = map[s] ?? s;
  return UNITS[n] ? n : s;
}

/** Omregner mellem to enheder af samme slags. null, hvis det ikke kan lade sig gøre. */
export function convertUnit(value: number, from: string | null | undefined, to: string | null | undefined): number | null {
  const f = normalizeUnit(from);
  const t = normalizeUnit(to);
  if (!f || !t) return null;
  if (f === t) return value;
  const a = UNITS[f];
  const b = UNITS[t];
  if (!a || !b || a.dim !== b.dim) return null;
  return (value * a.toBase) / b.toBase;
}

// ---------- Fordeling ----------

export type AllocationKey = { id: string; name: string; productValue: number; totalValue: number };

export type LineValueInput = {
  method: PcfAllocationMethod;
  quantity: number | null;
  total: number | null;
  percent: number | null;
  keyId: string | null;
};

/** Andel (0–1) efter en fordelingsnøgle */
export const keyShare = (k: AllocationKey) => (k.totalValue > 0 ? k.productValue / k.totalValue : 0);

/** Den mængde, der fordeles til produktet. null, hvis der mangler data. */
export function reportedQuantity(v: LineValueInput | undefined, keys: Map<string, AllocationKey>): number | null {
  if (!v) return null;
  switch (v.method) {
    case "DIRECT":
      return v.quantity;
    case "PERCENT":
      return v.total === null || v.percent === null ? null : (v.total * v.percent) / 100;
    case "KEY": {
      const k = v.keyId ? keys.get(v.keyId) : undefined;
      return v.total === null || !k ? null : v.total * keyShare(k);
    }
  }
}

// ---------- Beregning ----------

export type CalcFactor = {
  assignmentId: string;
  title: string;
  unit: string;
  kind: string;
  /** kg CO2e pr. enhed */
  scope1: number;
  scope2: number;
  scope3: number;
  source: string;
  ref: string;
};

export type CalcLine = {
  key: string;
  label: string;
  include: boolean;
  factors: CalcFactor[];
};

export type CalcRow = {
  lineKey: string;
  label: string;
  factor: CalcFactor | null;
  quantity: number | null;
  /** Kg CO2e */
  s1: number;
  s2: number;
  s3: number;
  total: number;
  status: "ok" | "no-factor" | "no-quantity";
};

export type PcfResult = {
  rows: CalcRow[];
  s1: number;
  s2: number;
  s3: number;
  /** kg CO2e i alt */
  total: number;
  outputQuantity: number | null;
  /** kg CO2e pr. outputenhed */
  perUnit: number | null;
  /** kg CO2e pr. kg produkt (kræver kg pr. enhed) */
  perKg: number | null;
  gaps: CalcRow[];
};

export function calculatePcf(
  lines: CalcLine[],
  values: Map<string, LineValueInput>,
  keys: Map<string, AllocationKey>,
  output: { quantity: number | null; kgPerUnit: number | null },
): PcfResult {
  const rows: CalcRow[] = [];
  for (const l of lines) {
    if (!l.include) continue;
    if (l.factors.length === 0) {
      rows.push({ lineKey: l.key, label: l.label, factor: null, quantity: null, s1: 0, s2: 0, s3: 0, total: 0, status: "no-factor" });
      continue;
    }
    for (const f of l.factors) {
      const q = reportedQuantity(values.get(valueKey(l.key, f.assignmentId)), keys);
      const s1 = q === null ? 0 : q * f.scope1;
      const s2 = q === null ? 0 : q * f.scope2;
      const s3 = q === null ? 0 : q * f.scope3;
      rows.push({ lineKey: l.key, label: l.label, factor: f, quantity: q, s1, s2, s3, total: s1 + s2 + s3, status: q === null ? "no-quantity" : "ok" });
    }
  }
  const sum = (k: "s1" | "s2" | "s3") => rows.reduce((a, r) => a + r[k], 0);
  const s1 = sum("s1");
  const s2 = sum("s2");
  const s3 = sum("s3");
  const total = s1 + s2 + s3;
  const qty = output.quantity && output.quantity > 0 ? output.quantity : null;
  const perUnit = qty ? total / qty : null;
  const perKg = perUnit !== null && output.kgPerUnit && output.kgPerUnit > 0 ? perUnit / output.kgPerUnit : null;
  return { rows, s1, s2, s3, total, outputQuantity: qty, perUnit, perKg, gaps: rows.filter((r) => r.status !== "ok") };
}

export const valueKey = (lineKey: string, assignmentId: string) => `${lineKey}|${assignmentId}`;
