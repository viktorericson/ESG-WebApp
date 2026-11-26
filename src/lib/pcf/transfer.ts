import type { Prisma } from "@/generated/prisma/client";

/**
 * PCF-delen af koncernflytningen (se org-transfer.ts): stamdata, egne faktorer, procesflows, PCF-linjer,
 * faktortildelinger og rapporteringsværdier.
 *
 * Faktorer fra de globale biblioteker (Klimakompasset, BR18, Den Store Klimadatabase) flyttes ikke – de kobles
 * på bibliotek, version og faktorens nøgle i den nye installation, som derfor skal have samme versioner importeret.
 */

type Db = Prisma.TransactionClient;

/** Gør datoer til tekst, som de står i data.json */
type Json<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] };

type Site = { id: string; companyId: string; locationId: string | null; name: string; address: string | null; note: string | null; validFrom: Date; validTo: Date | null; createdAt: Date };
type InventoryType = { id: string; name: string; createdAt: Date };
type Inventory = { id: string; siteId: string; typeId: string; name: string; note: string | null; validFrom: Date; validTo: Date | null; createdAt: Date };
type SourceAssignment = { id: string; siteId: string | null; inventoryId: string | null; source: string; note: string | null; validFrom: Date; validTo: Date | null; createdAt: Date };
type Supplier = { id: string; companyId: string; name: string; address: string | null; country: string | null; department: string | null; email: string | null; validFrom: Date; validTo: Date | null; createdAt: Date };
type Component = { id: string; kind: string; supplierId: string; inventoryId: string; name: string; sources: string[]; note: string | null; validFrom: Date; validTo: Date | null; createdAt: Date };
type Product = { id: string; companyId: string; name: string; note: string | null; createdAt: Date; archivedAt: Date | null };
type Customer = { id: string; companyId: string; name: string; address: string | null; department: string | null; email: string | null; createdAt: Date };
type CustomFactor = { id: string; name: string; category: string | null; country: string | null; unit: string; scope1: number; scope2: number; scope3: number; source: string | null; createdAt: Date };
type Flow = { id: string; productId: string; year: number; outputUnit: string | null; outputQuantity: number | null; kgPerUnit: number | null; outputNote: string | null; createdAt: Date };
type FlowNode = { id: string; flowId: string; kind: string; inventoryId: string | null; componentId: string | null; x: number; y: number };
type FlowEdge = { flowId: string; fromNodeId: string; toNodeId: string };
type FlowLine = { id: string; flowId: string; key: string; include: boolean; note: string | null };
type AllocationKey = { id: string; flowId: string; name: string; productValue: number; totalValue: number; unit: string | null; note: string | null };
type LineValue = { flowId: string; lineKey: string; assignmentId: string; method: string; quantity: number | null; total: number | null; totalFromEsg: boolean; percent: number | null; keyId: string | null; note: string | null };

/** Faktoren på en tildeling: koncernens egen (id i pakken) eller en fra et globalt bibliotek (bibliotek, version og nøgle) */
export type FactorRef =
  | { custom: string }
  | { library: "KLIMAKOMPASSET"; version: string; year: number; key: string }
  | { library: "BR18"; version: string; code: string }
  | { library: "BCD"; version: string; country: string; code: string };

type Assignment = {
  id: string;
  sourceAssignmentId: string | null;
  componentId: string | null;
  componentSource: string | null;
  flowLineId: string | null;
  library: string | null;
  factor: FactorRef;
  note: string | null;
  createdAt: Date;
};

export type PcfBundle = {
  inventoryTypes: Json<InventoryType>[];
  sites: Json<Site>[];
  inventories: Json<Inventory>[];
  sourceAssignments: Json<SourceAssignment>[];
  suppliers: Json<Supplier>[];
  components: Json<Component>[];
  products: Json<Product>[];
  customers: Json<Customer>[];
  customFactors: Json<CustomFactor>[];
  flows: Json<Flow>[];
  flowNodes: FlowNode[];
  flowEdges: FlowEdge[];
  flowLines: FlowLine[];
  allocationKeys: AllocationKey[];
  assignments: Json<Assignment>[];
  lineValues: LineValue[];
};

/** Rækker med id'er, der skal have nye id'er ved import */
export const pcfIdRows = (p: PcfBundle) => [
  ...p.inventoryTypes,
  ...p.sites,
  ...p.inventories,
  ...p.sourceAssignments,
  ...p.suppliers,
  ...p.components,
  ...p.products,
  ...p.customers,
  ...p.customFactors,
  ...p.flows,
  ...p.flowNodes,
  ...p.flowLines,
  ...p.allocationKeys,
  ...p.assignments,
];

/**
 * PCF-linjernes nøgler indeholder id'er (fx `src:<kilde>`, `comp:<komponent>:MATERIAL`, `tr:s:<fra>:<til>`).
 * Hver del, der er et kendt gammelt id, skiftes ud med det nye; resten bevares.
 */
export function remapLineKey(key: string, ids: ReadonlyMap<string, string>): string {
  return key
    .split(":")
    .map((part) => ids.get(part) ?? part)
    .join(":");
}

const json = <T extends object>(row: T): Json<T> =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])) as Json<T>;

const date = (s: string | null) => (s ? new Date(s) : null);

/* ------------------------------------------------------------------ */
/* Eksport                                                             */
/* ------------------------------------------------------------------ */

export async function exportPcf(db: Db, orgId: string): Promise<PcfBundle> {
  const company = { company: { organizationId: orgId } };
  const [inventoryTypes, sites, suppliers, products, customers, customFactors] = await Promise.all([
    db.pcfInventoryType.findMany({ where: { organizationId: orgId }, select: { id: true, name: true, createdAt: true }, orderBy: { createdAt: "asc" } }),
    db.pcfSite.findMany({ where: company, orderBy: { createdAt: "asc" } }),
    db.pcfSupplier.findMany({ where: company, orderBy: { createdAt: "asc" } }),
    db.pcfProduct.findMany({ where: company, orderBy: { createdAt: "asc" } }),
    db.pcfCustomer.findMany({ where: company, orderBy: { createdAt: "asc" } }),
    db.pcfCustomFactor.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } }),
  ]);
  const siteIds = sites.map((s) => s.id);
  const inventories = await db.pcfInventory.findMany({ where: { siteId: { in: siteIds } }, orderBy: { createdAt: "asc" } });
  const inventoryIds = inventories.map((i) => i.id);
  const [sourceAssignments, components, flows] = await Promise.all([
    db.pcfSourceAssignment.findMany({ where: { OR: [{ siteId: { in: siteIds } }, { inventoryId: { in: inventoryIds } }] }, orderBy: { createdAt: "asc" } }),
    db.pcfComponent.findMany({ where: { inventoryId: { in: inventoryIds } }, orderBy: { createdAt: "asc" } }),
    db.pcfFlow.findMany({ where: { product: company }, orderBy: [{ productId: "asc" }, { year: "asc" }] }),
  ]);
  const flowIds = flows.map((f) => f.id);
  const inFlows = { flowId: { in: flowIds } };
  const [flowNodes, flowEdges, flowLines, allocationKeys, lineValues, assignments] = await Promise.all([
    db.pcfFlowNode.findMany({ where: inFlows }),
    db.pcfFlowEdge.findMany({ where: inFlows }),
    db.pcfFlowLine.findMany({ where: inFlows }),
    db.pcfAllocationKey.findMany({ where: inFlows }),
    db.pcfLineValue.findMany({ where: inFlows }),
    db.pcfFactorAssignment.findMany({
      where: {
        OR: [{ sourceAssignmentId: { in: sourceAssignments.map((s) => s.id) } }, { componentId: { in: components.map((c) => c.id) } }, { flowLine: { flowId: { in: flowIds } } }],
      },
      include: factorRefInclude,
      orderBy: { createdAt: "asc" },
    }),
  ]);

  return {
    inventoryTypes: inventoryTypes.map(json),
    sites: sites.map(json),
    inventories: inventories.map(json),
    sourceAssignments: sourceAssignments.map(json),
    suppliers: suppliers.map(json),
    components: components.map(json),
    products: products.map(json),
    customers: customers.map(({ id, companyId, name, address, department, email, createdAt }) => json({ id, companyId, name, address, department, email, createdAt })),
    customFactors: customFactors.map(({ id, name, category, country, unit, scope1, scope2, scope3, source, createdAt }) => json({ id, name, category, country, unit, scope1, scope2, scope3, source, createdAt })),
    flows: flows.map(({ id, productId, year, outputUnit, outputQuantity, kgPerUnit, outputNote, createdAt }) => json({ id, productId, year, outputUnit, outputQuantity, kgPerUnit, outputNote, createdAt })),
    flowNodes,
    flowEdges: flowEdges.map(({ flowId, fromNodeId, toNodeId }) => ({ flowId, fromNodeId, toNodeId })),
    flowLines,
    allocationKeys,
    assignments: assignments.map((a) => {
      const factor = factorRefOf(a);
      if (!factor) throw new Error(`PCF-faktortildeling ${a.id} har ingen faktor.`);
      return json({ id: a.id, sourceAssignmentId: a.sourceAssignmentId, componentId: a.componentId, componentSource: a.componentSource, flowLineId: a.flowLineId, library: a.library, factor, note: a.note, createdAt: a.createdAt });
    }),
    lineValues: lineValues.map(({ flowId, lineKey, assignmentId, method, quantity, total, totalFromEsg, percent, keyId, note }) => ({ flowId, lineKey, assignmentId, method, quantity, total, totalFromEsg, percent, keyId, note })),
  };
}

/* ------------------------------------------------------------------ */
/* Import                                                              */
/* ------------------------------------------------------------------ */

const libraryName: Record<string, string> = { KLIMAKOMPASSET: "Klimakompasset", BR18: "BR18", BCD: "Den Store Klimadatabase" };

export type ResolvedFactor = { kkFactorId?: string; br18FactorId?: string; bcdFactorId?: string };

/** Biblioteksfaktoren (eller egen faktor) på en række med kk/br18/bcd/custom-relationer → reference i pakken */
export function factorRefOf(a: {
  customFactorId: string | null;
  kkFactor: { year: number; key: string; version: { version: string } } | null;
  br18Factor: { code: string; version: { version: string } } | null;
  bcdFactor: { code: string; country: string; version: { version: string } } | null;
}): FactorRef | null {
  if (a.customFactorId) return { custom: a.customFactorId };
  if (a.kkFactor) return { library: "KLIMAKOMPASSET", version: a.kkFactor.version.version, year: a.kkFactor.year, key: a.kkFactor.key };
  if (a.br18Factor) return { library: "BR18", version: a.br18Factor.version.version, code: a.br18Factor.code };
  if (a.bcdFactor) return { library: "BCD", version: a.bcdFactor.version.version, country: a.bcdFactor.country, code: a.bcdFactor.code };
  return null;
}

/** Felter til Prisma-include, så factorRefOf kan bruges */
export const factorRefInclude = {
  kkFactor: { select: { year: true, key: true, version: { select: { version: true } } } },
  br18Factor: { select: { code: true, version: { select: { version: true } } } },
  bcdFactor: { select: { code: true, country: true, version: { select: { version: true } } } },
} as const;

/**
 * Finder bibliotekfaktorerne i denne installation, før der skrives noget. Returnerer rækkens gamle id → felter
 * til den nye række, og en forklaring for hver biblioteksversion eller faktor, der mangler.
 */
export async function resolveFactorRefs(db: Db, rows: { id: string; factor: FactorRef }[]): Promise<{ factors: Map<string, ResolvedFactor>; missing: string[] }> {
  const factors = new Map<string, ResolvedFactor>();
  const missing = new Set<string>();
  const versions = await db.pcfLibraryVersion.findMany({ select: { id: true, library: true, version: true } });
  for (const a of rows) {
    const f = a.factor;
    if ("custom" in f) continue;
    const versionId = versions.find((v) => v.library === f.library && v.version === f.version)?.id;
    if (!versionId) {
      missing.add(`${libraryName[f.library]} version ${f.version} er ikke importeret`);
      continue;
    }
    if (f.library === "KLIMAKOMPASSET") {
      const hit = await db.pcfFactorKK.findUnique({ where: { versionId_year_key: { versionId, year: f.year, key: f.key } }, select: { id: true } });
      if (hit) factors.set(a.id, { kkFactorId: hit.id });
      else missing.add(`Klimakompasset ${f.version} mangler faktoren ${f.key} (${f.year})`);
    } else if (f.library === "BR18") {
      const hit = await db.pcfFactorBR18.findUnique({ where: { versionId_code: { versionId, code: f.code } }, select: { id: true } });
      if (hit) factors.set(a.id, { br18FactorId: hit.id });
      else missing.add(`BR18 ${f.version} mangler faktoren ${f.code}`);
    } else {
      const hit = await db.pcfFactorBCD.findUnique({ where: { versionId_country_code: { versionId, country: f.country, code: f.code } }, select: { id: true } });
      if (hit) factors.set(a.id, { bcdFactorId: hit.id });
      else missing.add(`Den Store Klimadatabase ${f.version} mangler faktoren ${f.code} (${f.country})`);
    }
  }
  return { factors, missing: [...missing] };
}

/** PCF-tildelingernes bibliotekfaktorer i denne installation (se resolveFactorRefs) */
export const resolvePcfFactors = (db: Db, p: PcfBundle) => resolveFactorRefs(db, p.assignments);

/** Skriver PCF-data for den nye koncern. `map` giver nye id'er (fastlagt på forhånd med pcfIdRows). */
export async function importPcf(
  tx: Db,
  p: PcfBundle,
  orgId: string,
  ids: ReadonlyMap<string, string>,
  map: (old: string | null | undefined) => string | null,
  factors: Map<string, ResolvedFactor>,
): Promise<void> {
  const m = (old: string) => map(old)!;
  type Src = Prisma.PcfSourceAssignmentCreateManyInput["source"];

  if (p.inventoryTypes.length) await tx.pcfInventoryType.createMany({ data: p.inventoryTypes.map((t) => ({ id: m(t.id), organizationId: orgId, name: t.name, createdAt: new Date(t.createdAt) })) });
  if (p.sites.length) {
    await tx.pcfSite.createMany({
      data: p.sites.map((s) => ({ id: m(s.id), companyId: m(s.companyId), locationId: map(s.locationId), name: s.name, address: s.address, note: s.note, validFrom: new Date(s.validFrom), validTo: date(s.validTo), createdAt: new Date(s.createdAt) })),
    });
  }
  if (p.inventories.length) {
    await tx.pcfInventory.createMany({
      data: p.inventories.map((i) => ({ id: m(i.id), siteId: m(i.siteId), typeId: m(i.typeId), name: i.name, note: i.note, validFrom: new Date(i.validFrom), validTo: date(i.validTo), createdAt: new Date(i.createdAt) })),
    });
  }
  if (p.sourceAssignments.length) {
    await tx.pcfSourceAssignment.createMany({
      data: p.sourceAssignments.map((s) => ({
        id: m(s.id),
        siteId: map(s.siteId),
        inventoryId: map(s.inventoryId),
        source: s.source as Src,
        note: s.note,
        validFrom: new Date(s.validFrom),
        validTo: date(s.validTo),
        createdAt: new Date(s.createdAt),
      })),
    });
  }
  if (p.suppliers.length) {
    await tx.pcfSupplier.createMany({
      data: p.suppliers.map((s) => ({
        id: m(s.id),
        companyId: m(s.companyId),
        name: s.name,
        address: s.address,
        country: s.country,
        department: s.department,
        email: s.email,
        validFrom: new Date(s.validFrom),
        validTo: date(s.validTo),
        createdAt: new Date(s.createdAt),
      })),
    });
  }
  if (p.components.length) {
    await tx.pcfComponent.createMany({
      data: p.components.map((c) => ({
        id: m(c.id),
        kind: c.kind as Prisma.PcfComponentCreateManyInput["kind"],
        supplierId: m(c.supplierId),
        inventoryId: m(c.inventoryId),
        name: c.name,
        sources: c.sources as Src[],
        note: c.note,
        validFrom: new Date(c.validFrom),
        validTo: date(c.validTo),
        createdAt: new Date(c.createdAt),
      })),
    });
  }
  if (p.products.length) {
    await tx.pcfProduct.createMany({ data: p.products.map((x) => ({ id: m(x.id), companyId: m(x.companyId), name: x.name, note: x.note, createdAt: new Date(x.createdAt), archivedAt: date(x.archivedAt) })) });
  }
  if (p.customers.length) {
    await tx.pcfCustomer.createMany({
      data: p.customers.map((c) => ({ id: m(c.id), companyId: m(c.companyId), name: c.name, address: c.address, department: c.department, email: c.email, createdAt: new Date(c.createdAt) })),
    });
  }
  if (p.customFactors.length) {
    await tx.pcfCustomFactor.createMany({
      data: p.customFactors.map((f) => ({
        id: m(f.id),
        organizationId: orgId,
        name: f.name,
        category: f.category,
        country: f.country,
        unit: f.unit,
        scope1: f.scope1,
        scope2: f.scope2,
        scope3: f.scope3,
        source: f.source,
        createdAt: new Date(f.createdAt),
      })),
    });
  }
  if (p.flows.length) {
    await tx.pcfFlow.createMany({
      data: p.flows.map((f) => ({
        id: m(f.id),
        productId: m(f.productId),
        year: f.year,
        outputUnit: f.outputUnit,
        outputQuantity: f.outputQuantity,
        kgPerUnit: f.kgPerUnit,
        outputNote: f.outputNote,
        createdAt: new Date(f.createdAt),
      })),
    });
  }
  if (p.flowNodes.length) {
    await tx.pcfFlowNode.createMany({
      data: p.flowNodes.map((n) => ({ id: m(n.id), flowId: m(n.flowId), kind: n.kind as Prisma.PcfFlowNodeCreateManyInput["kind"], inventoryId: map(n.inventoryId), componentId: map(n.componentId), x: n.x, y: n.y })),
    });
  }
  if (p.flowEdges.length) await tx.pcfFlowEdge.createMany({ data: p.flowEdges.map((e) => ({ flowId: m(e.flowId), fromNodeId: m(e.fromNodeId), toNodeId: m(e.toNodeId) })) });
  if (p.flowLines.length) await tx.pcfFlowLine.createMany({ data: p.flowLines.map((l) => ({ id: m(l.id), flowId: m(l.flowId), key: remapLineKey(l.key, ids), include: l.include, note: l.note })) });
  if (p.allocationKeys.length) {
    await tx.pcfAllocationKey.createMany({
      data: p.allocationKeys.map((k) => ({ id: m(k.id), flowId: m(k.flowId), name: k.name, productValue: k.productValue, totalValue: k.totalValue, unit: k.unit, note: k.note })),
    });
  }
  if (p.assignments.length) {
    await tx.pcfFactorAssignment.createMany({
      data: p.assignments.map((a) => ({
        id: m(a.id),
        sourceAssignmentId: map(a.sourceAssignmentId),
        componentId: map(a.componentId),
        componentSource: a.componentSource as Src | null,
        flowLineId: map(a.flowLineId),
        library: a.library as Prisma.PcfFactorAssignmentCreateManyInput["library"],
        customFactorId: "custom" in a.factor ? m(a.factor.custom) : null,
        ...factors.get(a.id),
        note: a.note,
        createdAt: new Date(a.createdAt),
      })),
    });
  }
  if (p.lineValues.length) {
    await tx.pcfLineValue.createMany({
      data: p.lineValues.map((v) => ({
        flowId: m(v.flowId),
        lineKey: remapLineKey(v.lineKey, ids),
        assignmentId: m(v.assignmentId),
        method: v.method as Prisma.PcfLineValueCreateManyInput["method"],
        quantity: v.quantity,
        total: v.total,
        totalFromEsg: v.totalFromEsg,
        percent: v.percent,
        keyId: map(v.keyId),
        note: v.note,
      })),
    });
  }
}
