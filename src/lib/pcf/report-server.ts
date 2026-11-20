import "server-only";
import type { PcfSource } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { calculatePcf, convertUnit, keyShare, valueKey, type AllocationKey, type CalcFactor, type CalcLine, type LineValueInput } from "./calc";
import type { ExportData, ExportRow } from "./export";
import { FACTOR_KIND_LABELS, viewAssignment } from "./factors";
import { deriveLines, type DerivedLine } from "./flow";
import { loadCatalog, loadFlow } from "./flow-server";
import { PCF_SOURCE_LABELS } from "./masterdata";

const factorInclude = { kkFactor: { include: { version: { select: { version: true } } } }, br18Factor: { include: { version: { select: { version: true } } } }, bcdFactor: { include: { version: { select: { version: true } } } }, customFactor: true } as const;

export type EsgTotal = { value: number; unit: string; label: string };

type Q = { value?: unknown; unit?: unknown } | undefined;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Lokationens samlede forbrug for kilden i ESG-dataene for året (el, fjernvarme, vand eller affald) */
function esgTotalFor(source: PcfSource, answers: Map<string, Record<string, unknown>>): EsgTotal | null {
  const q = (mod: string, key: string, label: string): EsgTotal | null => {
    const a = answers.get(mod);
    const v = a?.[key] as Q;
    const n = num(v?.value);
    return n === null || typeof v?.unit !== "string" ? null : { value: n, unit: v.unit, label };
  };
  switch (source) {
    case "ELECTRICITY":
      return answers.get("location.energy")?.buysElectricity === "yes" ? q("location.energy", "electricity", "Indkøbt el (ESG)") : null;
    case "HEATING":
      return answers.get("location.energy")?.buysDistrictHeating === "yes" ? q("location.energy", "districtHeatingAmount", "Fjernvarme (ESG)") : null;
    case "WATER":
      return q("location.water", "waterIntake", "Vandindtag (ESG)");
    case "WASTE": {
      const rows = answers.get("location.waste")?.wasteRows;
      if (!Array.isArray(rows) || rows.length === 0) return null;
      let kg = 0;
      for (const r of rows as Record<string, unknown>[]) kg += convertUnit(num(r.generated) ?? 0, String(r.unit ?? "kg"), "kg") ?? 0;
      return { value: kg / 1000, unit: "ton", label: "Affald i alt (ESG)" };
    }
    default:
      return null;
  }
}

export type ReportLine = DerivedLine & {
  label: string;
  packaging: boolean;
  include: boolean;
  note: string | null;
  factors: (CalcFactor & { version: string | null; country: string | null; library: string; esg: { value: number; label: string } | null; esgUnavailable: string | null })[];
};

/** Alt til rapporteringssiden og eksporten: linjer, faktorer (opslået for året), værdier, nøgler og resultat */
export async function loadReport(flowId: string) {
  const { flow, nodes, edges } = await loadFlow(flowId);
  const full = await db.pcfFlow.findUniqueOrThrow({
    where: { id: flowId },
    include: { keys: { orderBy: { name: "asc" } }, values: true, lines: { include: { factors: { include: factorInclude } } }, product: { include: { company: { select: { id: true, name: true, cvr: true, organizationId: true } } } } },
  });
  const catalog = await loadCatalog(flow.product.companyId, flow.year);
  const derived = deriveLines(nodes, edges, catalog);
  const lineByKey = new Map(full.lines.map((l) => [l.key, l]));

  const sourceIds = derived.flatMap((l) => ("sourceAssignmentId" in l.ref ? [l.ref.sourceAssignmentId] : []));
  const componentIds = derived.flatMap((l) => ("componentId" in l.ref ? [l.ref.componentId] : []));
  const [sourceAssignments, compFactors] = await Promise.all([
    db.pcfSourceAssignment.findMany({
      where: { id: { in: sourceIds } },
      include: { factors: { include: factorInclude, orderBy: { createdAt: "asc" } }, site: { select: { locationId: true } }, inventory: { select: { site: { select: { locationId: true } } } } },
    }),
    db.pcfFactorAssignment.findMany({ where: { componentId: { in: componentIds } }, include: factorInclude, orderBy: { createdAt: "asc" } }),
  ]);
  const saById = new Map(sourceAssignments.map((s) => [s.id, s]));

  // Klimakompasset: brug samme nøgle for rapporteringsåret, hvis faktoren er valgt for et andet år
  const allAssignments = [...sourceAssignments.flatMap((s) => s.factors), ...compFactors, ...full.lines.flatMap((l) => l.factors)];
  const kkOther = allAssignments.flatMap((a) => (a.kkFactor && a.kkFactor.year !== flow.year ? [a.kkFactor] : []));
  const kkYear = kkOther.length
    ? await db.pcfFactorKK.findMany({ where: { year: flow.year, OR: kkOther.map((k) => ({ versionId: k.versionId, key: k.key })) } })
    : [];
  const kkFor = (k: { versionId: string; key: string; year: number }) => (k.year === flow.year ? null : kkYear.find((x) => x.versionId === k.versionId && x.key === k.key) ?? null);

  // ESG-data for de koblede lokationer i rapporteringsåret
  const locationIds = [...new Set(sourceAssignments.map((s) => s.site?.locationId ?? s.inventory?.site.locationId).filter((x): x is string => !!x))];
  const period = locationIds.length ? await db.reportingPeriod.findFirst({ where: { organizationId: full.product.company.organizationId, year: flow.year } }) : null;
  const moduleData = period ? await db.moduleData.findMany({ where: { periodId: period.id, locationId: { in: locationIds }, moduleKey: { in: ["location.energy", "location.water", "location.waste"] } } }) : [];
  const answersByLocation = new Map<string, Map<string, Record<string, unknown>>>();
  for (const m of moduleData) {
    const map = answersByLocation.get(m.locationId!) ?? new Map();
    map.set(m.moduleKey, (m.answers ?? {}) as Record<string, unknown>);
    answersByLocation.set(m.locationId!, map);
  }

  const lines: ReportLine[] = derived.map((l) => {
    const r = l.ref;
    const fl = lineByKey.get(l.key);
    const assignments =
      "flowLineKey" in r ? (fl?.factors ?? []) : "sourceAssignmentId" in r ? (saById.get(r.sourceAssignmentId)?.factors ?? []) : compFactors.filter((f) => f.componentId === r.componentId && f.componentSource === r.source);
    const sa = "sourceAssignmentId" in r ? saById.get(r.sourceAssignmentId) : undefined;
    const locationId = sa?.site?.locationId ?? sa?.inventory?.site.locationId ?? null;
    const esg = locationId ? esgTotalFor(l.source, answersByLocation.get(locationId) ?? new Map()) : null;
    const label = `${l.path.join(" | ")} | ${PCF_SOURCE_LABELS[l.source]}`;
    return {
      ...l,
      label,
      packaging: "componentId" in r ? (catalog.components.get(r.componentId)?.packaging ?? false) : false,
      include: fl?.include !== false,
      note: fl?.note ?? null,
      factors: assignments.flatMap((a) => {
        const kk = a.kkFactor ? (kkFor(a.kkFactor) ?? a.kkFactor) : null;
        const view = viewAssignment({ ...a, kkFactor: kk });
        if (!view) return [];
        const converted = esg ? convertUnit(esg.value, esg.unit, view.unit) : null;
        const version = a.kkFactor?.version.version ?? a.br18Factor?.version.version ?? a.bcdFactor?.version.version ?? null;
        return [
          {
            assignmentId: a.id,
            title: view.title,
            unit: view.unit,
            kind: view.kind,
            scope1: view.scope1,
            scope2: view.scope2,
            scope3: view.scope3,
            source: `${FACTOR_KIND_LABELS[view.kind]}${kk ? ` ${kk.year}` : ""}`,
            ref: view.ref,
            version,
            country: view.country,
            library: FACTOR_KIND_LABELS[view.kind],
            esg: esg && converted !== null ? { value: converted, label: esg.label } : null,
            esgUnavailable: !locationId ? null : !esg ? "Ingen ESG-data for året" : converted === null ? `ESG-enheden (${esg.unit}) passer ikke til faktorens (${view.unit})` : null,
          },
        ];
      }),
    };
  });

  const keys = new Map<string, AllocationKey>(full.keys.map((k) => [k.id, k]));
  const values = new Map<string, LineValueInput & { id: string; totalFromEsg: boolean; note: string | null }>();
  for (const v of full.values) {
    const line = lines.find((l) => l.key === v.lineKey);
    const f = line?.factors.find((x) => x.assignmentId === v.assignmentId);
    // ESG-totalen læses frisk hver gang, så den følger ESG-dataene
    const total = v.totalFromEsg ? (f?.esg?.value ?? null) : v.total;
    values.set(valueKey(v.lineKey, v.assignmentId), { id: v.id, method: v.method, quantity: v.quantity, total, percent: v.percent, keyId: v.keyId, totalFromEsg: v.totalFromEsg, note: v.note });
  }

  const calcLines: CalcLine[] = lines.map((l) => ({ key: l.key, label: l.label, include: l.include, factors: l.factors }));
  const result = calculatePcf(calcLines, values, keys, { quantity: full.outputQuantity, kgPerUnit: full.kgPerUnit });

  return { flow: full, product: full.product, lines, keys: full.keys, values, result };
}

export type PcfReport = Awaited<ReturnType<typeof loadReport>>;

// ---------- Eksport ----------

const CATEGORY: Record<PcfSource, string> = {
  MATERIAL: "Råvare",
  ELECTRICITY: "Energi",
  HEATING: "Procesenergi",
  WATER: "Vandforsyning",
  WASTE_WATER: "Spildevand",
  WASTE: "Affald",
  PROCESS_EMISSION: "Procesudledning",
  TRANSPORT_EXTERNAL: "Transport",
  TRANSPORT_INTERNAL: "Intern transport",
  SOLD_PRODUCTS: "Solgte produkter",
};

const pct = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 2 });

/** Rapporten i den form, Excel-eksporten bruger (kun medtagne linjer) */
export function toExportData(r: PcfReport, generatedBy: string, generatedAt = new Date()): ExportData {
  const keyById = new Map(r.keys.map((k) => [k.id, k]));
  const rows: ExportRow[] = [];
  for (const l of r.lines.filter((x) => x.include)) {
    const [site = "", inventory = "", component = ""] = l.path;
    const base = {
      lineLabel: `${component || inventory || site}: ${PCF_SOURCE_LABELS[l.source]}${l.detail ? ` (${l.detail})` : ""}`,
      category: l.packaging && l.source === "MATERIAL" ? "Emballage" : CATEGORY[l.source],
      site,
      inventory,
      component,
      source: PCF_SOURCE_LABELS[l.source],
      note: l.note,
    };
    if (l.factors.length === 0) {
      rows.push({ ...base, factor: null, factorKind: null, factorRef: null, factorCountry: null, factorSource: null, library: null, version: null, unit: null, scope1: null, scope2: null, scope3: null, quantity: null, allocation: "–", totalBeforeAllocation: null, custom: false });
      continue;
    }
    for (const f of l.factors) {
      const v = r.values.get(valueKey(l.key, f.assignmentId));
      const calc = r.result.rows.find((x) => x.lineKey === l.key && x.factor?.assignmentId === f.assignmentId);
      const k = v?.keyId ? keyById.get(v.keyId) : undefined;
      const allocation =
        !v || v.method === "DIRECT"
          ? "Nej"
          : v.method === "PERCENT"
            ? `Ja – ${pct.format(v.percent ?? 0)} %${v.totalFromEsg ? " af ESG-total" : ""}`
            : `Ja – nøgle "${k?.name ?? "?"}" (${pct.format(k ? keyShare(k) * 100 : 0)} %)${v.totalFromEsg ? " af ESG-total" : ""}`;
      rows.push({
        ...base,
        lineLabel: l.factors.length > 1 ? `${base.lineLabel} – ${f.title}` : base.lineLabel,
        note: [l.note, v?.note].filter(Boolean).join(" ") || null,
        factor: f.title,
        factorKind: f.kind,
        factorRef: f.ref || null,
        factorCountry: f.country,
        factorSource: f.source,
        library: f.library,
        version: f.version,
        unit: f.unit,
        scope1: f.scope1,
        scope2: f.scope2,
        scope3: f.scope3,
        quantity: calc?.quantity ?? null,
        allocation,
        totalBeforeAllocation: v && v.method !== "DIRECT" ? v.total : null,
        custom: f.kind === "CUSTOM",
      });
    }
  }
  const kinds = new Set(rows.map((x) => x.factorKind));
  const attributions = [
    kinds.has("KLIMAKOMPASSET") ? "Klimakompassets emissionsfaktorer, Energistyrelsen" : null,
    kinds.has("BR18") ? "BR18 Tabel 7, Social- og Boligstyrelsen" : null,
    kinds.has("BCD") ? "Den Store Klimadatabase, CONCITO, licens CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)" : null,
  ].filter((x): x is string => !!x);

  return {
    companyName: r.product.company.name,
    cvr: r.product.company.cvr,
    productName: r.product.name,
    year: r.flow.year,
    outputQuantity: r.flow.outputQuantity,
    outputUnit: r.flow.outputUnit,
    kgPerUnit: r.flow.kgPerUnit,
    outputNote: r.flow.outputNote,
    generatedAt,
    generatedBy,
    rows,
    excluded: r.lines.filter((l) => !l.include).map((l) => l.label),
    appTotalKg: r.result.total,
    attributions,
  };
}
