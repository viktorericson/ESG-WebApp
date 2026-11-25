"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { requirePcfAccess } from "@/lib/pcf/access";
import {
  componentSchema,
  customerSchema,
  inventorySchema,
  inventoryTypeSchema,
  productSchema,
  siteSchema,
  sourceAssignmentSchema,
  sourceAssignmentUpdateSchema,
  supplierSchema,
} from "@/lib/pcf/masterdata";
import { fieldErrors, type ActionState } from "@/lib/validation";

/**
 * Stamdata i PCF (Qlik "PCF Master data"). Alle rækker hører til ét selskab, og kun koncernadmin og
 * selskabets ansvarlige må ændre dem. Ejerskabet slås altid op i databasen, ikke i formularen.
 */

const NO_ACCESS: ActionState = { error: "Du har ikke adgang til at ændre stamdata for dette selskab." };
const NOT_FOUND: ActionState = { error: "Rækken findes ikke længere. Genindlæs siden." };

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/** FormData → objekt. Felter i `arrays` (fx afkrydsningsbokse) bliver lister. */
function formObject(fd: FormData, arrays: string[] = []) {
  const o: Record<string, unknown> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string" && !k.startsWith("$")) o[k] = v;
  for (const k of arrays) o[k] = fd.getAll(k).map(String);
  return o;
}

type Ctx = Awaited<ReturnType<typeof requirePcfAccess>>;

/** Selskabet skal høre til koncernen, og brugeren skal kunne redigere det */
async function editableCompany(ctx: Ctx, orgId: string, companyId: string | null | undefined) {
  if (!companyId) return false;
  const company = await db.company.findFirst({ where: { id: companyId, organizationId: orgId, archivedAt: null }, select: { id: true } });
  return !!company && ctx.access.canEditCompany(companyId);
}

function done(orgId: string, msg: string, id?: string): ActionState {
  revalidatePath(`/org/${orgId}/pcf`, "layout");
  return { ok: msg, id };
}

async function log(ctx: Ctx, orgId: string, action: string, entityType: string, entityId: string, data?: Prisma.InputJsonValue) {
  await audit({ organizationId: orgId, userId: ctx.user.id, action, entityType, entityId, data });
}

/** Fremmednøgler (fx en leverandør, der stadig bruges) giver en læsbar fejl i stedet for en undtagelse */
function inUse(e: unknown, msg: string): ActionState {
  if (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === "P2003" || e.code === "P2014")) return { error: msg };
  throw e;
}

// ---------- Ejerskab pr. type ----------

const owner = {
  site: (id: string) => db.pcfSite.findUnique({ where: { id }, select: { companyId: true } }).then((r) => r?.companyId),
  inventory: (id: string) => db.pcfInventory.findUnique({ where: { id }, select: { site: { select: { companyId: true } } } }).then((r) => r?.site.companyId),
  supplier: (id: string) => db.pcfSupplier.findUnique({ where: { id }, select: { companyId: true } }).then((r) => r?.companyId),
  component: (id: string) => db.pcfComponent.findUnique({ where: { id }, select: { supplier: { select: { companyId: true } } } }).then((r) => r?.supplier.companyId),
  product: (id: string) => db.pcfProduct.findUnique({ where: { id }, select: { companyId: true } }).then((r) => r?.companyId),
  customer: (id: string) => db.pcfCustomer.findUnique({ where: { id }, select: { companyId: true } }).then((r) => r?.companyId),
  source: async (id: string) => {
    const r = await db.pcfSourceAssignment.findUnique({
      where: { id },
      select: { site: { select: { companyId: true } }, inventory: { select: { site: { select: { companyId: true } } } } },
    });
    return r?.site?.companyId ?? r?.inventory?.site.companyId;
  },
};

// ---------- Lokationer ----------

export async function savePcfSite(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  const id = str(fd, "id");
  const companyId = id ? await owner.site(id) : str(fd, "companyId");
  if (id && !companyId) return NOT_FOUND;
  if (!(await editableCompany(ctx, orgId, companyId))) return NO_ACCESS;

  const parsed = siteSchema.safeParse(formObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const data = { ...parsed.data };
  // Koblet til en ESG-lokation: lokationen skal høre til samme selskab, og tomme felter udfyldes fra den
  if (data.locationId) {
    const loc = await db.location.findFirst({ where: { id: data.locationId, companyId: companyId!, archivedAt: null } });
    if (!loc) return { fieldErrors: { locationId: "Vælg en af selskabets lokationer" } };
    data.name ??= loc.name;
    data.address ??= loc.address;
  }
  const values = { ...data, name: data.name! };
  const site = id ? await db.pcfSite.update({ where: { id }, data: values }) : await db.pcfSite.create({ data: { ...values, companyId: companyId! } });
  await log(ctx, orgId, id ? "pcf.site.update" : "pcf.site.create", "PcfSite", site.id, { name: site.name });
  return done(orgId, id ? "Lokationen er gemt." : `Lokationen "${site.name}" er oprettet.`, site.id);
}

// ---------- Underlokationer og typer ----------

export async function savePcfInventory(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  const id = str(fd, "id");
  const parsed = inventorySchema.safeParse(formObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const companyId = await owner.site(parsed.data.siteId);
  if (!(await editableCompany(ctx, orgId, companyId))) return NO_ACCESS;
  if (id && (await owner.inventory(id)) !== companyId) return NOT_FOUND;
  const type = await db.pcfInventoryType.findFirst({ where: { id: parsed.data.typeId, organizationId: orgId } });
  if (!type) return { fieldErrors: { typeId: "Vælg en type" } };

  const inv = id ? await db.pcfInventory.update({ where: { id }, data: parsed.data }) : await db.pcfInventory.create({ data: parsed.data });
  await log(ctx, orgId, id ? "pcf.inventory.update" : "pcf.inventory.create", "PcfInventory", inv.id, { name: inv.name });
  return done(orgId, id ? "Underlokationen er gemt." : `Underlokationen "${inv.name}" er oprettet.`, inv.id);
}

export async function createPcfInventoryType(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  if (!ctx.access.managesAnyCompany) return NO_ACCESS;
  const parsed = inventoryTypeSchema.safeParse(formObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const exists = await db.pcfInventoryType.findFirst({ where: { organizationId: orgId, name: { equals: parsed.data.name, mode: "insensitive" } } });
  if (exists) return { fieldErrors: { name: "Typen findes allerede" } };
  const type = await db.pcfInventoryType.create({ data: { organizationId: orgId, name: parsed.data.name } });
  await log(ctx, orgId, "pcf.inventoryType.create", "PcfInventoryType", type.id, { name: type.name });
  return done(orgId, `Typen "${type.name}" er oprettet.`, type.id);
}

export async function deletePcfInventoryType(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  if (!ctx.access.managesAnyCompany) return NO_ACCESS;
  const type = await db.pcfInventoryType.findFirst({ where: { id: str(fd, "id"), organizationId: orgId }, include: { _count: { select: { inventories: true } } } });
  if (!type) return NOT_FOUND;
  if (type._count.inventories > 0) return { error: `"${type.name}" bruges af ${type._count.inventories} underlokation(er) og kan ikke slettes.` };
  await db.pcfInventoryType.delete({ where: { id: type.id } });
  await log(ctx, orgId, "pcf.inventoryType.delete", "PcfInventoryType", type.id, { name: type.name });
  return done(orgId, `Typen "${type.name}" er slettet.`);
}

// ---------- Kilder ----------

export async function createPcfSources(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  const parsed = sourceAssignmentSchema.safeParse(formObject(fd, ["sources"]));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const { siteId, inventoryId, sources, ...rest } = parsed.data;
  const companyId = siteId ? await owner.site(siteId) : await owner.inventory(inventoryId!);
  if (!(await editableCompany(ctx, orgId, companyId))) return NO_ACCESS;

  // Kilder, der allerede findes i en overlappende periode samme sted, oprettes ikke igen
  const existing = await db.pcfSourceAssignment.findMany({
    where: {
      siteId,
      inventoryId,
      source: { in: sources },
      validFrom: rest.validTo ? { lte: rest.validTo } : undefined,
      OR: [{ validTo: null }, { validTo: { gte: rest.validFrom } }],
    },
    select: { source: true },
  });
  const taken = new Set(existing.map((e) => e.source));
  const fresh = sources.filter((s) => !taken.has(s));
  if (fresh.length === 0) return { error: "De valgte kilder findes allerede her i perioden." };

  await db.pcfSourceAssignment.createMany({ data: fresh.map((source) => ({ ...rest, siteId, inventoryId, source })) });
  await log(ctx, orgId, "pcf.source.create", siteId ? "PcfSite" : "PcfInventory", (siteId ?? inventoryId)!, { sources: fresh });
  const added = fresh.length === 1 ? "Kilden er tilføjet." : `${fresh.length} kilder er tilføjet.`;
  return done(orgId, taken.size ? `${added} ${taken.size} fandtes allerede og er sprunget over.` : added);
}

export async function updatePcfSource(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  const id = str(fd, "id");
  const companyId = await owner.source(id);
  if (!companyId) return NOT_FOUND;
  if (!(await editableCompany(ctx, orgId, companyId))) return NO_ACCESS;
  const parsed = sourceAssignmentUpdateSchema.safeParse(formObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  await db.pcfSourceAssignment.update({ where: { id }, data: parsed.data });
  await log(ctx, orgId, "pcf.source.update", "PcfSourceAssignment", id);
  return done(orgId, "Kilden er gemt.");
}

// ---------- Leverandører, komponenter, produkter, kunder ----------

export async function savePcfSupplier(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  const id = str(fd, "id");
  const companyId = id ? await owner.supplier(id) : str(fd, "companyId");
  if (id && !companyId) return NOT_FOUND;
  if (!(await editableCompany(ctx, orgId, companyId))) return NO_ACCESS;
  const parsed = supplierSchema.safeParse(formObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const s = id ? await db.pcfSupplier.update({ where: { id }, data: parsed.data }) : await db.pcfSupplier.create({ data: { ...parsed.data, companyId: companyId! } });
  await log(ctx, orgId, id ? "pcf.supplier.update" : "pcf.supplier.create", "PcfSupplier", s.id, { name: s.name });
  return done(orgId, id ? "Leverandøren er gemt." : `Leverandøren "${s.name}" er oprettet.`, s.id);
}

export async function savePcfComponent(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  const id = str(fd, "id");
  const parsed = componentSchema.safeParse(formObject(fd, ["sources"]));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const [supplierCo, inventoryCo] = await Promise.all([owner.supplier(parsed.data.supplierId), owner.inventory(parsed.data.inventoryId)]);
  if (!supplierCo || supplierCo !== inventoryCo) return { fieldErrors: { inventoryId: "Leverandør og underlokation skal høre til samme selskab" } };
  if (!(await editableCompany(ctx, orgId, supplierCo))) return NO_ACCESS;
  if (id && (await owner.component(id)) !== supplierCo) return NOT_FOUND;

  const c = id ? await db.pcfComponent.update({ where: { id }, data: parsed.data }) : await db.pcfComponent.create({ data: parsed.data });
  const label = c.kind === "PACKAGING" ? "Emballagen" : "Komponenten";
  await log(ctx, orgId, id ? "pcf.component.update" : "pcf.component.create", "PcfComponent", c.id, { name: c.name });
  return done(orgId, id ? `${label} er gemt.` : `${label} "${c.name}" er oprettet.`, c.id);
}

export async function savePcfProduct(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  const id = str(fd, "id");
  const companyId = id ? await owner.product(id) : str(fd, "companyId");
  if (id && !companyId) return NOT_FOUND;
  if (!(await editableCompany(ctx, orgId, companyId))) return NO_ACCESS;
  const parsed = productSchema.safeParse(formObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const p = id ? await db.pcfProduct.update({ where: { id }, data: parsed.data }) : await db.pcfProduct.create({ data: { ...parsed.data, companyId: companyId! } });
  await log(ctx, orgId, id ? "pcf.product.update" : "pcf.product.create", "PcfProduct", p.id, { name: p.name });
  return done(orgId, id ? "Produktet er gemt." : `Produktet "${p.name}" er oprettet.`, p.id);
}

export async function savePcfCustomer(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  const id = str(fd, "id");
  const companyId = id ? await owner.customer(id) : str(fd, "companyId");
  if (id && !companyId) return NOT_FOUND;
  if (!(await editableCompany(ctx, orgId, companyId))) return NO_ACCESS;
  const parsed = customerSchema.safeParse(formObject(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const c = id ? await db.pcfCustomer.update({ where: { id }, data: parsed.data }) : await db.pcfCustomer.create({ data: { ...parsed.data, companyId: companyId! } });
  await log(ctx, orgId, id ? "pcf.customer.update" : "pcf.customer.create", "PcfCustomer", c.id, { name: c.name });
  return done(orgId, id ? "Kunden er gemt." : `Kunden "${c.name}" er oprettet.`, c.id);
}

// ---------- Sletning ----------

const ENTITY = z.enum(["site", "inventory", "source", "supplier", "component", "product", "customer"]);

/** Sletter én stamdatarække. Produkter arkiveres, så deres historik bevares. */
export async function deletePcfEntity(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  const entity = ENTITY.safeParse(str(fd, "entity"));
  if (!entity.success) return NOT_FOUND;
  const id = str(fd, "id");
  const companyId = await owner[entity.data](id);
  if (!companyId) return NOT_FOUND;
  if (!(await editableCompany(ctx, orgId, companyId))) return NO_ACCESS;

  try {
    switch (entity.data) {
      case "site":
        await db.pcfSite.delete({ where: { id } });
        break;
      case "inventory":
        await db.pcfInventory.delete({ where: { id } });
        break;
      case "source":
        await db.pcfSourceAssignment.delete({ where: { id } });
        break;
      case "supplier":
        await db.pcfSupplier.delete({ where: { id } });
        break;
      case "component":
        await db.pcfComponent.delete({ where: { id } });
        break;
      case "product":
        await db.pcfProduct.update({ where: { id }, data: { archivedAt: new Date() } });
        break;
      case "customer":
        await db.pcfCustomer.delete({ where: { id } });
        break;
    }
  } catch (e) {
    return inUse(e, entity.data === "supplier" ? "Leverandøren bruges af en eller flere komponenter. Slet eller flyt dem først." : "Rækken bruges andre steder og kan ikke slettes.");
  }
  await log(ctx, orgId, `pcf.${entity.data}.delete`, entity.data, id);
  return done(orgId, entity.data === "product" ? "Produktet er arkiveret." : "Rækken er slettet.");
}
