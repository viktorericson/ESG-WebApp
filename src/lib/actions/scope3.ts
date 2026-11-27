"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOrgAccess } from "@/lib/auth";
import { evaluateFormula, isFormula } from "@/lib/formula";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { FactorKind } from "@/lib/pcf/factors";
import { searchFactorLibrary, searchSchema, type FactorSearch, type FactorSearchResult } from "@/lib/pcf/factor-search";
import { parseDanishNumber } from "@/lib/pcf/number";
import { orgPeriod, scope3CompanyAccess, scope3ItemAccess, scope3SupplierAccess } from "@/lib/scope3/access";
import { SCOPE3_CONTACT_STATUSES } from "@/lib/scope3/labels";
import { fieldErrors, type ActionState } from "@/lib/validation";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const optText = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim() || null);
const NO_ACCESS: ActionState = { error: "Du har ikke adgang til at ændre scope 3 for dette selskab." };

/** Alle scope 3-sider for koncernen (oversigt, leverandører og selskabets nøgletal) */
const refresh = (orgId: string) => revalidatePath(`/org/${orgId}`, "layout");

// ---------- Leverandører ----------

const supplierSchema = z.object({
  name: z.string().trim().min(1, "Angiv leverandørens navn").max(200),
  cvr: optText,
  country: optText,
  contactPerson: optText,
  email: z
    .string()
    .optional()
    .transform((v) => (v ?? "").trim() || null)
    .pipe(z.email("Ugyldig e-mailadresse").nullable()),
  phone: optText,
  note: optText,
});

export async function saveScope3Supplier(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const id = str(fd, "id");
  const ctx = id ? await scope3SupplierAccess(orgId, id) : await scope3CompanyAccess(orgId, str(fd, "companyId"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const parsed = supplierSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const s = id
    ? await db.scope3Supplier.update({ where: { id }, data: parsed.data })
    : await db.scope3Supplier.create({ data: { ...parsed.data, companyId: ctx.company.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: id ? "scope3.supplier.update" : "scope3.supplier.create", entityType: "Scope3Supplier", entityId: s.id, data: { name: s.name } });
  refresh(orgId);
  return { ok: id ? "Leverandøren er gemt." : `${s.name} er oprettet.`, id: s.id };
}

export async function archiveScope3Supplier(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await scope3SupplierAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  await db.scope3Supplier.update({ where: { id: ctx.supplier.id }, data: { archivedAt: new Date() } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.supplier.archive", entityType: "Scope3Supplier", entityId: ctx.supplier.id, data: { name: ctx.supplier.name } });
  refresh(orgId);
  // Leverandørsiden findes ikke længere for en arkiveret leverandør
  redirect(`/org/${orgId}/companies/${ctx.company.id}/scope3`);
}

const contactSchema = z.object({
  status: z.enum(SCOPE3_CONTACT_STATUSES),
  contactedAt: z
    .string()
    .optional()
    .transform((v) => (v ? new Date(`${v}T12:00:00Z`) : null))
    .refine((d) => d === null || !Number.isNaN(d.getTime()), "Ugyldig dato"),
  note: optText,
});

/** Kontaktstatus for leverandøren i et rapporteringsår */
export async function saveScope3Contact(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await scope3SupplierAccess(orgId, str(fd, "supplierId"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const period = await orgPeriod(orgId, str(fd, "periodId"));
  if (!period) return { error: "Rapporteringsåret findes ikke." };
  const parsed = contactSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  // Sættes status til kontaktet uden dato, bruges dags dato
  const contactedAt = parsed.data.contactedAt ?? (parsed.data.status === "NOT_CONTACTED" ? null : new Date());
  const data = { ...parsed.data, contactedAt };
  await db.scope3SupplierContact.upsert({
    where: { supplierId_periodId: { supplierId: ctx.supplier.id, periodId: period.id } },
    create: { ...data, supplierId: ctx.supplier.id, periodId: period.id },
    update: data,
  });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.supplier.contact", entityType: "Scope3Supplier", entityId: ctx.supplier.id, data: { year: period.year, status: data.status } });
  refresh(orgId);
  return { ok: "Status er gemt." };
}

// ---------- Grupper (fælles for koncernen) ----------

const groupSchema = z.object({
  name: z.string().trim().min(1, "Angiv gruppens navn").max(120),
  category: z.coerce.number().int().min(1, "Vælg kategori").max(15),
  description: optText,
});

async function requireGroupEditor(orgId: string) {
  const ctx = await requireOrgAccess(orgId);
  return ctx.organization.esgEnabled && ctx.access.managesAnyCompany ? ctx : null;
}

export async function saveScope3Group(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requireGroupEditor(orgId);
  if (!ctx) return { error: "Kun koncernadmin og selskabsansvarlige kan ændre varegrupper." };
  const parsed = groupSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const id = str(fd, "id");
  if (id && !(await db.scope3Group.count({ where: { id, organizationId: orgId } }))) return { error: "Gruppen findes ikke." };
  const clash = await db.scope3Group.findFirst({ where: { organizationId: orgId, name: { equals: parsed.data.name, mode: "insensitive" }, NOT: id ? { id } : undefined } });
  if (clash) return { fieldErrors: { name: "Der findes allerede en gruppe med det navn." } };
  const g = id ? await db.scope3Group.update({ where: { id }, data: parsed.data }) : await db.scope3Group.create({ data: { ...parsed.data, organizationId: orgId } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: id ? "scope3.group.update" : "scope3.group.create", entityType: "Scope3Group", entityId: g.id, data: { name: g.name } });
  refresh(orgId);
  return { ok: id ? "Gruppen er gemt." : `Gruppen "${g.name}" er oprettet.`, id: g.id };
}

export async function deleteScope3Group(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requireGroupEditor(orgId);
  if (!ctx) return NO_ACCESS;
  const g = await db.scope3Group.findFirst({ where: { id: str(fd, "id"), organizationId: orgId }, include: { _count: { select: { items: { where: { archivedAt: null } } } } } });
  if (!g) return { error: "Gruppen findes ikke." };
  if (g._count.items > 0) return { error: `"${g.name}" bruges af ${g._count.items} vare(r). Flyt varerne til en anden gruppe først.` };
  await db.scope3Group.delete({ where: { id: g.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.group.delete", entityType: "Scope3Group", entityId: g.id, data: { name: g.name } });
  refresh(orgId);
  return { ok: "Gruppen er slettet." };
}

// ---------- Varer ----------

const itemSchema = z.object({
  name: z.string().trim().min(1, "Angiv varens navn").max(200),
  unit: z.string().trim().min(1, "Angiv enhed, fx stk, kg eller kr.").max(30),
  groupId: optText,
  note: optText,
});

export async function saveScope3Item(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const id = str(fd, "id");
  const ctx = id ? await scope3ItemAccess(orgId, id) : await scope3SupplierAccess(orgId, str(fd, "supplierId"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const parsed = itemSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  if (parsed.data.groupId && !(await db.scope3Group.count({ where: { id: parsed.data.groupId, organizationId: orgId } }))) {
    return { fieldErrors: { groupId: "Gruppen findes ikke." } };
  }
  const it = id
    ? await db.scope3Item.update({ where: { id }, data: parsed.data })
    : await db.scope3Item.create({ data: { ...parsed.data, supplierId: ctx.supplier.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: id ? "scope3.item.update" : "scope3.item.create", entityType: "Scope3Item", entityId: it.id, data: { name: it.name } });
  refresh(orgId);
  return { ok: id ? "Varen er gemt." : `${it.name} er tilføjet.`, id: it.id };
}

export async function archiveScope3Item(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await scope3ItemAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  await db.scope3Item.update({ where: { id: ctx.item.id }, data: { archivedAt: new Date() } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.item.archive", entityType: "Scope3Item", entityId: ctx.item.id, data: { name: ctx.item.name } });
  refresh(orgId);
  return { ok: `${ctx.item.name} er fjernet.` };
}

/** Indkøbt mængde i et år. Tomt felt fjerner mængden. */
export async function saveScope3Quantity(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await scope3ItemAccess(orgId, str(fd, "itemId"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const period = await orgPeriod(orgId, str(fd, "periodId"));
  if (!period) return { error: "Rapporteringsåret findes ikke." };
  const quantity = parseDanishNumber(fd.get("quantity"));
  if (quantity !== null && (Number.isNaN(quantity) || quantity < 0)) return { fieldErrors: { quantity: "Angiv et tal på 0 eller derover" } };
  const where = { itemId_periodId: { itemId: ctx.item.id, periodId: period.id } };
  if (quantity === null) await db.scope3ItemQuantity.deleteMany({ where: { itemId: ctx.item.id, periodId: period.id } });
  else await db.scope3ItemQuantity.upsert({ where, create: { itemId: ctx.item.id, periodId: period.id, quantity }, update: { quantity } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.item.quantity", entityType: "Scope3Item", entityId: ctx.item.id, data: { year: period.year, quantity } });
  refresh(orgId);
  return { ok: "Gemt." };
}

// ---------- Faktorer på varer ----------

/** Søgning i faktorbibliotekerne fra ESG (kræver ikke, at PCF er slået til) */
export async function searchScope3Factors(input: FactorSearch): Promise<FactorSearchResult> {
  const p = searchSchema.parse(input);
  const ctx = await requireOrgAccess(p.orgId);
  if (!ctx.organization.esgEnabled || !(ctx.access.canViewAll || ctx.access.managesAnyCompany)) return { results: [], countries: [], years: [] };
  return searchFactorLibrary(p);
}

export async function addScope3ItemFactor(input: { orgId: string; itemId: string; kind: FactorKind; factorId: string }): Promise<ActionState> {
  const ctx = await scope3ItemAccess(input.orgId, input.itemId);
  if (!ctx?.canEdit) return NO_ACCESS;
  const exists =
    input.kind === "KLIMAKOMPASSET"
      ? await db.pcfFactorKK.count({ where: { id: input.factorId } })
      : input.kind === "BR18"
        ? await db.pcfFactorBR18.count({ where: { id: input.factorId } })
        : input.kind === "BCD"
          ? await db.pcfFactorBCD.count({ where: { id: input.factorId } })
          : await db.pcfCustomFactor.count({ where: { id: input.factorId, organizationId: input.orgId } });
  if (!exists) return { error: "Faktoren findes ikke." };
  const ref = {
    kkFactorId: input.kind === "KLIMAKOMPASSET" ? input.factorId : null,
    br18FactorId: input.kind === "BR18" ? input.factorId : null,
    bcdFactorId: input.kind === "BCD" ? input.factorId : null,
    customFactorId: input.kind === "CUSTOM" ? input.factorId : null,
  };
  if (await db.scope3ItemFactor.count({ where: { itemId: ctx.item.id, ...ref } })) return { ok: "Faktoren er allerede knyttet til varen." };
  const f = await db.scope3ItemFactor.create({ data: { itemId: ctx.item.id, amount: 1, ...ref } });
  await audit({ organizationId: input.orgId, userId: ctx.user.id, action: "scope3.item.factor.add", entityType: "Scope3ItemFactor", entityId: f.id, data: { item: ctx.item.name, kind: input.kind } });
  refresh(input.orgId);
  return { ok: "Faktoren er tilføjet." };
}

async function itemFactorAccess(orgId: string, id: string) {
  const f = await db.scope3ItemFactor.findUnique({ where: { id } });
  if (!f) return null;
  const ctx = await scope3ItemAccess(orgId, f.itemId);
  return ctx ? { ...ctx, factor: f } : null;
}

/** Faktorens enheder pr. vareenhed, fx 2,5 kg stål pr. stk. Starter feltet med "=", regnes det ud og regnestykket gemmes. */
export async function saveScope3ItemFactorAmount(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await itemFactorAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const raw = str(fd, "amount");
  let amount: number | null;
  let amountFormula: string | null = null;
  if (isFormula(raw)) {
    const r = evaluateFormula(raw);
    if ("error" in r) return { fieldErrors: { amount: r.error } };
    amount = r.value;
    amountFormula = raw.slice(0, 200);
  } else amount = parseDanishNumber(raw);
  if (amount === null || Number.isNaN(amount) || amount < 0) return { fieldErrors: { amount: amountFormula ? "Regnestykket giver et negativt tal" : "Angiv et tal på 0 eller derover, eller et regnestykke som =8*0,180" } };
  await db.scope3ItemFactor.update({ where: { id: ctx.factor.id }, data: { amount, amountFormula } });
  refresh(orgId);
  return { ok: "Gemt." };
}

export async function removeScope3ItemFactor(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await itemFactorAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  await db.scope3ItemFactor.delete({ where: { id: ctx.factor.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.item.factor.remove", entityType: "Scope3ItemFactor", entityId: ctx.factor.id, data: { item: ctx.item.name } });
  refresh(orgId);
  return { ok: "Faktoren er fjernet." };
}
