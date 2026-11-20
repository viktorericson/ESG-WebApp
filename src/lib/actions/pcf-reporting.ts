"use server";

import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { requirePcfAccess } from "@/lib/pcf/access";
import { keySchema, outputSchema, valueSchema } from "@/lib/pcf/reporting";
import { fieldErrors, type ActionState } from "@/lib/validation";

const NO_ACCESS: ActionState = { error: "Du har ikke adgang til at ændre rapporteringen for dette selskab." };
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

async function editableFlow(orgId: string, flowId: string) {
  const ctx = await requirePcfAccess(orgId);
  const flow = await db.pcfFlow.findUnique({ where: { id: flowId }, include: { product: { select: { companyId: true, company: { select: { organizationId: true } } } } } });
  if (!flow || flow.product.company.organizationId !== orgId) return { ctx, flow: null, ok: false as const };
  return { ctx, flow, ok: ctx.access.canEditCompany(flow.product.companyId) };
}

const refresh = (orgId: string) => revalidatePath(`/org/${orgId}/pcf`, "layout");

// ---------- Produceret mængde ----------

export async function savePcfOutput(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const { ctx, flow, ok } = await editableFlow(orgId, str(fd, "flowId"));
  if (!flow) return { error: "Flowet findes ikke." };
  if (!ok) return NO_ACCESS;
  const p = outputSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { fieldErrors: fieldErrors(p.error) };
  if (p.data.outputQuantity !== null && !p.data.outputUnit) return { fieldErrors: { outputUnit: "Angiv enheden for mængden" } };
  await db.pcfFlow.update({ where: { id: flow.id }, data: p.data });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "pcf.output.update", entityType: "PcfFlow", entityId: flow.id, data: { quantity: p.data.outputQuantity, unit: p.data.outputUnit } });
  refresh(orgId);
  return { ok: "Produceret mængde er gemt." };
}

// ---------- Fordelingsnøgler ----------

export async function savePcfAllocationKey(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const { ctx, flow, ok } = await editableFlow(orgId, str(fd, "flowId"));
  if (!flow) return { error: "Flowet findes ikke." };
  if (!ok) return NO_ACCESS;
  const p = keySchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { fieldErrors: fieldErrors(p.error) };
  const data = { ...p.data, productValue: p.data.productValue!, totalValue: p.data.totalValue! };
  const id = str(fd, "id");
  if (id && !(await db.pcfAllocationKey.count({ where: { id, flowId: flow.id } }))) return { error: "Nøglen findes ikke." };
  const k = id ? await db.pcfAllocationKey.update({ where: { id }, data }) : await db.pcfAllocationKey.create({ data: { ...data, flowId: flow.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: id ? "pcf.key.update" : "pcf.key.create", entityType: "PcfAllocationKey", entityId: k.id, data: { name: k.name } });
  refresh(orgId);
  return { ok: id ? "Nøglen er gemt." : `Nøglen "${k.name}" er oprettet.` };
}

export async function deletePcfAllocationKey(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const { ctx, flow, ok } = await editableFlow(orgId, str(fd, "flowId"));
  if (!flow) return { error: "Flowet findes ikke." };
  if (!ok) return NO_ACCESS;
  const k = await db.pcfAllocationKey.findFirst({ where: { id: str(fd, "id"), flowId: flow.id }, include: { _count: { select: { values: true } } } });
  if (!k) return { error: "Nøglen findes ikke." };
  if (k._count.values > 0) return { error: `"${k.name}" bruges på ${k._count.values} linje(r). Skift fordelingen på dem først.` };
  await db.pcfAllocationKey.delete({ where: { id: k.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "pcf.key.delete", entityType: "PcfAllocationKey", entityId: k.id, data: { name: k.name } });
  refresh(orgId);
  return { ok: "Nøglen er slettet." };
}

// ---------- Mængder pr. linje og faktor ----------

export async function savePcfLineValue(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const { flow, ok } = await editableFlow(orgId, str(fd, "flowId"));
  if (!flow) return { error: "Flowet findes ikke." };
  if (!ok) return NO_ACCESS;
  const lineKey = str(fd, "lineKey");
  const assignmentId = str(fd, "assignmentId");
  const p = valueSchema.safeParse(Object.fromEntries(fd));
  if (!p.success) return { fieldErrors: fieldErrors(p.error) };
  if (!(await db.pcfFlowLine.count({ where: { flowId: flow.id, key: lineKey } }))) return { error: "Linjen findes ikke længere i flowet. Genindlæs siden." };
  if (!(await db.pcfFactorAssignment.count({ where: { id: assignmentId } }))) return { error: "Faktoren er fjernet fra linjen. Genindlæs siden." };
  if (p.data.keyId && !(await db.pcfAllocationKey.count({ where: { id: p.data.keyId, flowId: flow.id } }))) return { fieldErrors: { keyId: "Vælg en af produktets nøgler" } };

  await db.pcfLineValue.upsert({
    where: { flowId_lineKey_assignmentId: { flowId: flow.id, lineKey, assignmentId } },
    create: { flowId: flow.id, lineKey, assignmentId, ...p.data },
    update: p.data,
  });
  refresh(orgId);
  return { ok: "Gemt" };
}
