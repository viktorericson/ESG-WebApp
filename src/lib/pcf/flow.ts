/**
 * Produktets procesflow (rene funktioner, ingen I/O).
 *
 * Et flow består af procestrin (en underlokation) og komponenter, forbundet med pile:
 *   komponent → trin   (komponenten indgår i trinnet)
 *   trin → trin        (produktet flyder videre)
 *
 * Ud fra flowet udledes PCF-linjerne (Qlik: "Build PCF"):
 *   - kilder på trinnets underlokation (el, varme, vand …) og på dens lokation (én gang pr. lokation)
 *   - komponentens egne kilder (materiale, ekstern transport …)
 *   - intern transport, når en komponent eller et trin ligger i en anden underlokation end det trin, det føder ind i
 */
import type { PcfSource } from "@/generated/prisma/enums";

export type FlowNode = { id: string; kind: "STEP" | "COMPONENT"; inventoryId: string | null; componentId: string | null; x: number; y: number };
export type FlowEdge = { from: string; to: string };

export type InventoryInfo = { id: string; name: string; siteId: string; siteName: string; sources: { id: string; source: PcfSource }[] };
export type SiteInfo = { id: string; name: string; sources: { id: string; source: PcfSource }[] };
export type ComponentInfo = { id: string; name: string; packaging: boolean; inventoryId: string; supplierName: string; sources: PcfSource[] };

export type FlowCatalog = {
  inventories: Map<string, InventoryInfo>;
  sites: Map<string, SiteInfo>;
  components: Map<string, ComponentInfo>;
};

/** Reference til hvor linjens faktorer ligger */
export type LineRef = { sourceAssignmentId: string } | { componentId: string; source: PcfSource } | { flowLineKey: string };

export type DerivedLine = {
  key: string;
  ref: LineRef;
  source: PcfSource;
  /** Lokation | Underlokation | Komponent */
  path: string[];
  /** Ekstra forklaring, fx "fra Saltsyre tank til Produktion AluPAC" */
  detail: string | null;
  automatic: boolean;
};

export type FlowIssue = { nodeId: string | null; level: "error" | "warning"; message: string };

const SOURCE_ORDER: PcfSource[] = ["ELECTRICITY", "HEATING", "WATER", "WASTE_WATER", "WASTE", "PROCESS_EMISSION", "MATERIAL", "TRANSPORT_EXTERNAL", "TRANSPORT_INTERNAL", "SOLD_PRODUCTS"];
const bySource = (a: { source: PcfSource }, b: { source: PcfSource }) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source);

/** Er forbindelsen tilladt? Komponenter kan kun pege på trin; intet kan pege på en komponent; ingen løkker til sig selv. */
export function canConnect(from: FlowNode | undefined, to: FlowNode | undefined): boolean {
  if (!from || !to || from.id === to.id) return false;
  return to.kind === "STEP";
}

export function deriveLines(nodes: FlowNode[], edges: FlowEdge[], cat: FlowCatalog): DerivedLine[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const lines = new Map<string, DerivedLine>();
  const add = (l: DerivedLine) => {
    if (!lines.has(l.key)) lines.set(l.key, l);
  };

  const steps = nodes.filter((n) => n.kind === "STEP" && n.inventoryId && cat.inventories.has(n.inventoryId));

  // Lokationens egne kilder, én gang pr. lokation i flowet
  const seenSites = new Set<string>();
  for (const s of steps) {
    const inv = cat.inventories.get(s.inventoryId!)!;
    if (seenSites.has(inv.siteId)) continue;
    seenSites.add(inv.siteId);
    const site = cat.sites.get(inv.siteId);
    for (const a of [...(site?.sources ?? [])].sort(bySource)) {
      add({ key: `src:${a.id}`, ref: { sourceAssignmentId: a.id }, source: a.source, path: [inv.siteName], detail: null, automatic: false });
    }
  }

  for (const s of steps) {
    const inv = cat.inventories.get(s.inventoryId!)!;
    // Underlokationens kilder
    for (const a of [...inv.sources].sort(bySource)) {
      add({ key: `src:${a.id}`, ref: { sourceAssignmentId: a.id }, source: a.source, path: [inv.siteName, inv.name], detail: null, automatic: false });
    }
    // Input til trinnet
    for (const e of edges.filter((e) => e.to === s.id)) {
      const from = byId.get(e.from);
      if (!from) continue;
      if (from.kind === "COMPONENT" && from.componentId) {
        const c = cat.components.get(from.componentId);
        if (!c) continue;
        const cInv = cat.inventories.get(c.inventoryId);
        const cPath = [cInv?.siteName ?? "", cInv?.name ?? "", c.name];
        for (const src of [...c.sources].sort((a, b) => SOURCE_ORDER.indexOf(a) - SOURCE_ORDER.indexOf(b))) {
          add({ key: `comp:${c.id}:${src}`, ref: { componentId: c.id, source: src }, source: src, path: cPath, detail: src === "TRANSPORT_EXTERNAL" ? `fra ${c.supplierName}` : null, automatic: false });
        }
        if (c.inventoryId !== inv.id) {
          const key = `tr:c:${c.id}:${inv.id}`;
          add({ key, ref: { flowLineKey: key }, source: "TRANSPORT_INTERNAL", path: cPath, detail: `fra ${placeName(cInv, inv)} til ${placeName(inv, cInv)}`, automatic: true });
        }
      } else if (from.kind === "STEP" && from.inventoryId && from.inventoryId !== inv.id) {
        const fromInv = cat.inventories.get(from.inventoryId);
        if (!fromInv) continue;
        const key = `tr:s:${fromInv.id}:${inv.id}`;
        add({ key, ref: { flowLineKey: key }, source: "TRANSPORT_INTERNAL", path: [fromInv.siteName, fromInv.name], detail: `produkt til ${placeName(inv, fromInv)}`, automatic: true });
      }
    }
  }
  return [...lines.values()];
}

/** "Underlokation" eller "Lokation · Underlokation", når de to steder ligger på forskellige lokationer */
function placeName(inv: InventoryInfo | undefined, other: InventoryInfo | undefined) {
  if (!inv) return "ukendt";
  return other && other.siteId !== inv.siteId ? `${inv.siteName} · ${inv.name}` : inv.name;
}

export function validateFlow(nodes: FlowNode[], edges: FlowEdge[], cat: FlowCatalog, names: (n: FlowNode) => string): FlowIssue[] {
  const issues: FlowIssue[] = [];
  const steps = nodes.filter((n) => n.kind === "STEP");
  if (steps.length === 0) {
    issues.push({ nodeId: null, level: "error", message: "Tilføj mindst ét procestrin (en underlokation)." });
    return issues;
  }
  for (const n of nodes) {
    const missing = n.kind === "STEP" ? !n.inventoryId || !cat.inventories.has(n.inventoryId) : !n.componentId || !cat.components.has(n.componentId);
    if (missing) issues.push({ nodeId: n.id, level: "error", message: "Et element i flowet findes ikke længere i stamdata. Fjern det." });
  }
  for (const c of nodes.filter((n) => n.kind === "COMPONENT")) {
    if (!edges.some((e) => e.from === c.id)) issues.push({ nodeId: c.id, level: "warning", message: `${names(c)} er ikke forbundet til et procestrin og tælles ikke med.` });
  }
  if (nodes.length > 1) {
    for (const s of steps) {
      if (!edges.some((e) => e.from === s.id || e.to === s.id)) issues.push({ nodeId: s.id, level: "warning", message: `${names(s)} er ikke forbundet til resten af flowet.` });
    }
  }
  const ends = steps.filter((s) => !edges.some((e) => e.from === s.id && nodes.find((n) => n.id === e.to)?.kind === "STEP"));
  if (steps.length > 1 && ends.length > 1) {
    issues.push({ nodeId: null, level: "warning", message: `Flowet har ${ends.length} sluttrin. Normalt ender et produkt i ét trin.` });
  }
  if (hasCycle(nodes, edges)) issues.push({ nodeId: null, level: "error", message: "Flowet går i ring. Fjern en af pilene." });
  return issues;
}

export function hasCycle(nodes: FlowNode[], edges: FlowEdge[]): boolean {
  const out = new Map<string, string[]>();
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e.to]);
  const state = new Map<string, 1 | 2>();
  const visit = (id: string): boolean => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2) return false;
    state.set(id, 1);
    for (const t of out.get(id) ?? []) if (visit(t)) return true;
    state.set(id, 2);
    return false;
  };
  return nodes.some((n) => visit(n.id));
}

export const COL_WIDTH = 300;
export const ROW_HEIGHT = 110;

/**
 * Pæn placering fra venstre mod højre: trin i kolonner efter deres plads i kæden, komponenter i kolonnen
 * lige før det trin, de indgår i.
 */
export function autoLayout(nodes: FlowNode[], edges: FlowEdge[]): Map<string, { x: number; y: number }> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const stepEdges = edges.filter((e) => byId.get(e.from)?.kind === "STEP" && byId.get(e.to)?.kind === "STEP");
  const steps = nodes.filter((n) => n.kind === "STEP");
  const hasComponentInput = (s: FlowNode) => edges.some((e) => e.to === s.id && byId.get(e.from)?.kind === "COMPONENT");

  // Længste vej blandt trin (uden at gå i ring)
  const depth = new Map<string, number>();
  const calc = (id: string, seen: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const preds = stepEdges.filter((e) => e.to === id).map((e) => calc(e.from, seen) + 1);
    const base = hasComponentInput(byId.get(id)!) ? 1 : 0;
    const d = Math.max(base, ...preds);
    depth.set(id, d);
    return d;
  };
  for (const s of steps) calc(s.id, new Set());

  const column = new Map<string, number>();
  for (const s of steps) column.set(s.id, depth.get(s.id) ?? 0);
  for (const c of nodes.filter((n) => n.kind === "COMPONENT")) {
    const targets = edges.filter((e) => e.from === c.id).map((e) => column.get(e.to)).filter((d): d is number => d !== undefined);
    column.set(c.id, targets.length ? Math.max(0, Math.min(...targets) - 1) : 0);
  }

  const result = new Map<string, { x: number; y: number }>();
  const rows = new Map<number, number>();
  // Bevar nogenlunde den lodrette rækkefølge brugeren havde
  for (const n of [...nodes].sort((a, b) => a.y - b.y)) {
    const col = column.get(n.id) ?? 0;
    const row = rows.get(col) ?? 0;
    rows.set(col, row + 1);
    result.set(n.id, { x: col * COL_WIDTH, y: row * ROW_HEIGHT });
  }
  return result;
}
