"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { requirePcfAccess } from "@/lib/pcf/access";
import { canConnect, type FlowNode } from "@/lib/pcf/flow";
import { loadCatalog, syncFlowLines } from "@/lib/pcf/flow-server";
import type { ActionState } from "@/lib/validation";

const NO_ACCESS: ActionState = { error: "Du har ikke adgang til at ændre procesflowet for dette selskab." };
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

/** Flowet med produktets selskab, og om brugeren må redigere det */
async function editableFlow(orgId: string, flowId: string) {
  const ctx = await requirePcfAccess(orgId);
  const flow = await db.pcfFlow.findUnique({ where: { id: flowId }, include: { product: { select: { companyId: true, company: { select: { organizationId: true } } } } } });
  if (!flow || flow.product.company.organizationId !== orgId) return { ctx, flow: null, ok: false as const };
  return { ctx, flow, ok: ctx.access.canEditCompany(flow.product.companyId) };
}

const saveSchema = z.object({
  orgId: z.string().min(1),
  flowId: z.string().min(1),
  nodes: z
    .array(z.object({ id, kind: z.enum(["STEP", "COMPONENT"]), inventoryId: id.nullable(), componentId: id.nullable(), x: z.number().finite(), y: z.number().finite() }))
    .max(300),
  edges: z.array(z.object({ from: id, to: id })).max(600),
});

/** Gemmer hele diagrammet (autosave). Noder og pile valideres mod selskabets stamdata. */
export async function savePcfFlow(input: z.input<typeof saveSchema>): Promise<ActionState> {
  const p = saveSchema.safeParse(input);
  if (!p.success) return { error: "Flowet kunne ikke gemmes (ugyldige data)." };
  const { flow, ok } = await editableFlow(p.data.orgId, p.data.flowId);
  if (!flow) return { error: "Flowet findes ikke." };
  if (!ok) return NO_ACCESS;

  const cat = await loadCatalog(flow.product.companyId, flow.year);
  const nodes: FlowNode[] = p.data.nodes.filter((n) => (n.kind === "STEP" ? n.inventoryId && cat.inventories.has(n.inventoryId) : n.componentId && cat.components.has(n.componentId)));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const edges = p.data.edges.filter((e) => {
    const k = `${e.from}>${e.to}`;
    if (seen.has(k) || !canConnect(byId.get(e.from), byId.get(e.to))) return false;
    seen.add(k);
    return true;
  });

  // Node-id'er kommer fra klienten. De må ikke kollidere med noder i andre flows.
  const foreign = await db.pcfFlowNode.count({ where: { id: { in: nodes.map((n) => n.id) }, NOT: { flowId: flow.id } } });
  if (foreign > 0) return { error: "Flowet kunne ikke gemmes. Genindlæs siden." };

  await db.$transaction([
    db.pcfFlowEdge.deleteMany({ where: { flowId: flow.id } }),
    db.pcfFlowNode.deleteMany({ where: { flowId: flow.id, id: { notIn: nodes.map((n) => n.id) } } }),
    ...nodes.map((n) =>
      db.pcfFlowNode.upsert({
        where: { id: n.id },
        create: { id: n.id, flowId: flow.id, kind: n.kind, inventoryId: n.kind === "STEP" ? n.inventoryId : null, componentId: n.kind === "COMPONENT" ? n.componentId : null, x: n.x, y: n.y },
        update: { x: n.x, y: n.y },
      }),
    ),
    db.pcfFlowEdge.createMany({ data: edges.map((e) => ({ flowId: flow.id, fromNodeId: e.from, toNodeId: e.to })) }),
    db.pcfFlow.update({ where: { id: flow.id }, data: { updatedAt: new Date() } }),
  ]);
  await syncFlowLines(flow.id);
  revalidatePath(`/org/${p.data.orgId}/pcf/products`, "layout");
  return { ok: "Gemt" };
}

/** Medtag/udelad en linje og/eller ret dens note (Qlik: Build PCF) */
export async function updatePcfFlowLine(input: { orgId: string; flowId: string; key: string; include?: boolean; note?: string }): Promise<ActionState> {
  const { ctx, flow, ok } = await editableFlow(input.orgId, input.flowId);
  if (!flow) return { error: "Flowet findes ikke." };
  if (!ok) return NO_ACCESS;
  const line = await db.pcfFlowLine.findUnique({ where: { flowId_key: { flowId: flow.id, key: input.key } } });
  if (!line) return { error: "Linjen findes ikke længere. Genindlæs siden." };
  await db.pcfFlowLine.update({
    where: { id: line.id },
    data: { include: input.include ?? line.include, note: input.note === undefined ? line.note : input.note.trim().slice(0, 2000) || null },
  });
  if (input.include !== undefined) {
    await audit({ organizationId: input.orgId, userId: ctx.user.id, action: "pcf.flowLine.include", entityType: "PcfFlowLine", entityId: line.id, data: { key: input.key, include: input.include } });
  }
  revalidatePath(`/org/${input.orgId}/pcf/products`, "layout");
  return { ok: "Gemt" };
}

/** Kopierer et tidligere års flow (noder, pile, medtag og noter) til et tomt flow */
export async function copyPcfFlow(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = String(fd.get("orgId") ?? "");
  const flowId = String(fd.get("flowId") ?? "");
  const fromYear = Number(fd.get("fromYear"));
  const { ctx, flow, ok } = await editableFlow(orgId, flowId);
  if (!flow) return { error: "Flowet findes ikke." };
  if (!ok) return NO_ACCESS;
  if (await db.pcfFlowNode.count({ where: { flowId } })) return { error: "Flowet er ikke tomt." };
  const src = await db.pcfFlow.findUnique({ where: { productId_year: { productId: flow.productId, year: fromYear } }, include: { nodes: true, edges: true, lines: true } });
  if (!src) return { error: `Der er intet flow for ${fromYear}.` };

  const idMap = new Map(src.nodes.map((n) => [n.id, crypto.randomUUID()]));
  await db.$transaction([
    db.pcfFlowNode.createMany({ data: src.nodes.map((n) => ({ id: idMap.get(n.id)!, flowId, kind: n.kind, inventoryId: n.inventoryId, componentId: n.componentId, x: n.x, y: n.y })) }),
    db.pcfFlowEdge.createMany({ data: src.edges.map((e) => ({ flowId, fromNodeId: idMap.get(e.fromNodeId)!, toNodeId: idMap.get(e.toNodeId)! })) }),
    db.pcfFlowLine.createMany({ data: src.lines.map((l) => ({ flowId, key: l.key, include: l.include, note: l.note })), skipDuplicates: true }),
  ]);
  await syncFlowLines(flowId);
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "pcf.flow.copy", entityType: "PcfFlow", entityId: flowId, data: { fromYear } });
  revalidatePath(`/org/${orgId}/pcf/products`, "layout");
  redirect(`/org/${orgId}/pcf/products/${flow.productId}?year=${flow.year}&copied=${Date.now()}`);
}
