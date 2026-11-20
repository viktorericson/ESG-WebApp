import "server-only";
import { db } from "@/lib/db";
import type { Access } from "@/lib/permissions";
import { deriveLines, type ComponentInfo, type FlowCatalog, type FlowEdge, type FlowNode, type InventoryInfo, type SiteInfo } from "./flow";

/** Gyldig i rapporteringsåret (overlapper året) */
export function activeInYear(year: number) {
  const start = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, 11, 31));
  return { validFrom: { lte: end }, OR: [{ validTo: null }, { validTo: { gte: start } }] };
}

/** Selskabets underlokationer, lokationer og komponenter, der er aktive i året */
export async function loadCatalog(companyId: string, year: number): Promise<FlowCatalog> {
  const active = activeInYear(year);
  const sites = await db.pcfSite.findMany({
    where: { companyId, ...active },
    orderBy: { name: "asc" },
    include: {
      sources: { where: active, select: { id: true, source: true } },
      inventories: {
        where: active,
        orderBy: { name: "asc" },
        include: {
          sources: { where: active, select: { id: true, source: true } },
          components: { where: active, orderBy: { name: "asc" }, include: { supplier: { select: { name: true } } } },
        },
      },
    },
  });
  const cat: FlowCatalog = { sites: new Map<string, SiteInfo>(), inventories: new Map<string, InventoryInfo>(), components: new Map<string, ComponentInfo>() };
  for (const s of sites) {
    cat.sites.set(s.id, { id: s.id, name: s.name, sources: s.sources });
    for (const i of s.inventories) {
      cat.inventories.set(i.id, { id: i.id, name: i.name, siteId: s.id, siteName: s.name, sources: i.sources });
      for (const c of i.components) {
        cat.components.set(c.id, { id: c.id, name: c.name, packaging: c.kind === "PACKAGING", inventoryId: i.id, supplierName: c.supplier.name, sources: c.sources });
      }
    }
  }
  return cat;
}

export async function loadFlow(flowId: string) {
  const flow = await db.pcfFlow.findUniqueOrThrow({
    where: { id: flowId },
    include: { nodes: true, edges: true, product: { select: { id: true, name: true, companyId: true } } },
  });
  const nodes: FlowNode[] = flow.nodes.map((n) => ({ id: n.id, kind: n.kind, inventoryId: n.inventoryId, componentId: n.componentId, x: n.x, y: n.y }));
  const edges: FlowEdge[] = flow.edges.map((e) => ({ from: e.fromNodeId, to: e.toNodeId }));
  return { flow, nodes, edges };
}

/**
 * Holder flowets linjer (medtag, note og transportfaktorer) i takt med diagrammet: nye linjer oprettes,
 * linjer der ikke længere findes i flowet slettes.
 */
export async function syncFlowLines(flowId: string) {
  const { flow, nodes, edges } = await loadFlow(flowId);
  const cat = await loadCatalog(flow.product.companyId, flow.year);
  const keys = deriveLines(nodes, edges, cat).map((l) => l.key);
  const existing = await db.pcfFlowLine.findMany({ where: { flowId }, select: { key: true } });
  const have = new Set(existing.map((e) => e.key));
  await db.$transaction([
    db.pcfFlowLine.deleteMany({ where: { flowId, key: { notIn: keys } } }),
    db.pcfFlowLine.createMany({ data: keys.filter((k) => !have.has(k)).map((key) => ({ flowId, key })), skipDuplicates: true }),
  ]);
}

/** Produktets flow for året. Oprettes automatisk første gang, hvis brugeren må redigere selskabet. */
export async function openFlow(orgId: string, access: Access, productId: string, year: number) {
  const product = await db.pcfProduct.findFirst({ where: { id: productId, archivedAt: null, company: { organizationId: orgId } } });
  if (!product || !access.canViewCompany(product.companyId)) return null;
  const existing = await db.pcfFlow.findUnique({ where: { productId_year: { productId, year } } });
  if (existing || !access.canEditCompany(product.companyId)) return { product, flow: existing };
  return { product, flow: await db.pcfFlow.create({ data: { productId, year } }) };
}
