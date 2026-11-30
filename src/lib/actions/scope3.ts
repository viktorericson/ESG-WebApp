"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOrgAccess } from "@/lib/auth";
import { evaluateFormula, isFormula } from "@/lib/formula";
import { audit } from "@/lib/audit";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { FactorKind } from "@/lib/pcf/factors";
import { searchFactorLibrary, searchSchema, type FactorSearch, type FactorSearchResult } from "@/lib/pcf/factor-search";
import { parseDanishNumber } from "@/lib/pcf/number";
import { orgPeriod, scope3CompanyAccess, scope3FamilyAccess, scope3ItemAccess, scope3SupplierAccess, scope3WorkspaceAccess } from "@/lib/scope3/access";
import { WORKSPACE_NAME_MAX } from "@/lib/scope3/item-import";
import { SCOPE3_CONTACT_STATUSES } from "@/lib/scope3/labels";
import { copyFactorsFromNamesakes, resolveScope3Workspace } from "@/lib/scope3/workspaces";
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
  workspaceId: optText,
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
  const workspace = await resolveScope3Workspace(db, ctx.supplier.id, parsed.data.workspaceId);
  if (!workspace) return { fieldErrors: { workspaceId: "Workspacet findes ikke." } };
  const data = { ...parsed.data, workspaceId: workspace.id };
  const it = id ? await db.scope3Item.update({ where: { id }, data }) : await db.scope3Item.create({ data: { ...data, supplierId: ctx.supplier.id } });
  const withFactors = id ? 0 : await copyFactorsFromNamesakes(db, ctx.supplier.id, [it]);
  await audit({ organizationId: orgId, userId: ctx.user.id, action: id ? "scope3.item.update" : "scope3.item.create", entityType: "Scope3Item", entityId: it.id, data: { name: it.name } });
  refresh(orgId);
  return { ok: id ? "Varen er gemt." : `${it.name} er tilføjet${withFactors ? " med faktorerne fra en vare med samme navn" : ""}.`, id: it.id };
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

// ---------- Workspaces (fx én pr. importeret fil) ----------

const workspaceSchema = z.object({ name: z.string().trim().min(1, "Angiv et navn").max(WORKSPACE_NAME_MAX) });

export async function saveScope3Workspace(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await scope3WorkspaceAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const parsed = workspaceSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const clash = await db.scope3Workspace.findFirst({ where: { supplierId: ctx.supplier.id, name: { equals: parsed.data.name, mode: "insensitive" }, NOT: { id: ctx.workspace.id } } });
  if (clash) return { fieldErrors: { name: "Leverandøren har allerede et workspace med det navn." } };
  await db.scope3Workspace.update({ where: { id: ctx.workspace.id }, data: parsed.data });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.workspace.update", entityType: "Scope3Workspace", entityId: ctx.workspace.id, data: { name: parsed.data.name } });
  refresh(orgId);
  return { ok: "Workspacet er gemt." };
}

/** Sletter workspacet og fjerner dets varer (som når en enkelt vare fjernes) */
export async function deleteScope3Workspace(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await scope3WorkspaceAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const [archived] = await db.$transaction([
    db.scope3Item.updateMany({ where: { workspaceId: ctx.workspace.id, archivedAt: null }, data: { archivedAt: new Date() } }),
    db.scope3Workspace.delete({ where: { id: ctx.workspace.id } }),
  ]);
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.workspace.delete", entityType: "Scope3Workspace", entityId: ctx.workspace.id, data: { name: ctx.workspace.name, items: archived.count } });
  refresh(orgId);
  return { ok: `"${ctx.workspace.name}" er slettet${archived.count ? ` med ${archived.count === 1 ? "1 vare" : `${archived.count} varer`}` : ""}.` };
}

// ---------- Faktorer på varer ----------

/** Søgning i faktorbibliotekerne fra ESG (kræver ikke, at PCF er slået til) */
export async function searchScope3Factors(input: FactorSearch): Promise<FactorSearchResult> {
  const p = searchSchema.parse(input);
  const ctx = await requireOrgAccess(p.orgId);
  if (!ctx.organization.esgEnabled || !(ctx.access.canViewAll || ctx.access.managesAnyCompany)) return { results: [], countries: [], years: [] };
  return searchFactorLibrary(p);
}

type FactorRefIds = { kkFactorId: string | null; br18FactorId: string | null; bcdFactorId: string | null; customFactorId: string | null };

/** Faktor-id'erne til en valgt faktor, eller null hvis faktoren ikke findes (egne faktorer skal høre til koncernen) */
async function factorRefFor(orgId: string, kind: FactorKind, factorId: string): Promise<FactorRefIds | null> {
  const exists =
    kind === "KLIMAKOMPASSET"
      ? await db.pcfFactorKK.count({ where: { id: factorId } })
      : kind === "BR18"
        ? await db.pcfFactorBR18.count({ where: { id: factorId } })
        : kind === "BCD"
          ? await db.pcfFactorBCD.count({ where: { id: factorId } })
          : await db.pcfCustomFactor.count({ where: { id: factorId, organizationId: orgId } });
  if (!exists) return null;
  return {
    kkFactorId: kind === "KLIMAKOMPASSET" ? factorId : null,
    br18FactorId: kind === "BR18" ? factorId : null,
    bcdFactorId: kind === "BCD" ? factorId : null,
    customFactorId: kind === "CUSTOM" ? factorId : null,
  };
}

const sameRef = (a: FactorRefIds, b: FactorRefIds) => a.kkFactorId === b.kkFactorId && a.br18FactorId === b.br18FactorId && a.bcdFactorId === b.bcdFactorId && a.customFactorId === b.customFactorId;
const refOf = (f: FactorRefIds): FactorRefIds => ({ kkFactorId: f.kkFactorId, br18FactorId: f.br18FactorId, bcdFactorId: f.bcdFactorId, customFactorId: f.customFactorId });

/** Mængdefeltet: tal eller regnestykke ("=8*0,180"). Tomt → null. */
function parseAmount(raw: string): { amount: number | null; amountFormula: string | null } | { error: string } {
  if (isFormula(raw)) {
    const r = evaluateFormula(raw);
    if ("error" in r) return { error: r.error };
    if (r.value < 0) return { error: "Regnestykket giver et negativt tal" };
    return { amount: r.value, amountFormula: raw.slice(0, 200) };
  }
  const amount = parseDanishNumber(raw);
  if (amount !== null && (Number.isNaN(amount) || amount < 0)) return { error: "Angiv et tal på 0 eller derover, eller et regnestykke som =8*0,180" };
  return { amount, amountFormula: null };
}

export async function addScope3ItemFactor(input: { orgId: string; itemId: string; kind: FactorKind; factorId: string }): Promise<ActionState> {
  const ctx = await scope3ItemAccess(input.orgId, input.itemId);
  if (!ctx?.canEdit) return NO_ACCESS;
  const ref = await factorRefFor(input.orgId, input.kind, input.factorId);
  if (!ref) return { error: "Faktoren findes ikke." };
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
  const parsed = parseAmount(str(fd, "amount"));
  if ("error" in parsed) return { fieldErrors: { amount: parsed.error } };
  const { familyFactorId } = ctx.factor;
  if (parsed.amount === null) {
    // Tomt felt på en arvet faktor: brug varekategoriens standardmængde igen
    const ff = familyFactorId ? await db.scope3FamilyFactor.findUnique({ where: { id: familyFactorId } }) : null;
    if (!ff) return { fieldErrors: { amount: "Angiv et tal på 0 eller derover, eller et regnestykke som =8*0,180" } };
    await db.scope3ItemFactor.update({ where: { id: ctx.factor.id }, data: { amount: ff.amount, amountFormula: ff.amountFormula, ownAmount: false } });
  } else {
    await db.scope3ItemFactor.update({ where: { id: ctx.factor.id }, data: { amount: parsed.amount, amountFormula: parsed.amountFormula, ownAmount: !!familyFactorId } });
  }
  refresh(orgId);
  return { ok: "Gemt." };
}

export async function removeScope3ItemFactor(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await itemFactorAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  if (ctx.factor.familyFactorId) return { error: "Faktoren kommer fra varekategorien. Fjern den dér, eller flyt varen ud af varekategorien." };
  await db.scope3ItemFactor.delete({ where: { id: ctx.factor.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.item.factor.remove", entityType: "Scope3ItemFactor", entityId: ctx.factor.id, data: { item: ctx.item.name } });
  refresh(orgId);
  return { ok: "Faktoren er fjernet." };
}

// ---------- Varekategorier (fx "Chips" med flere smage) ----------

type Tx = Prisma.TransactionClient;
type FamilyFactorRow = FactorRefIds & { id: string; amount: number; amountFormula: string | null };

/**
 * Giver varerne varekategoriens faktorer. Har en vare allerede samme faktor som egen faktor, bliver den
 * tilknyttet varekategorien med varens egen mængde, så der ikke opstår dubletter.
 */
async function linkFamilyFactors(tx: Tx, itemIds: string[], familyFactors: FamilyFactorRow[]) {
  if (!itemIds.length || !familyFactors.length) return;
  const existing = await tx.scope3ItemFactor.findMany({ where: { itemId: { in: itemIds } } });
  const create: Prisma.Scope3ItemFactorCreateManyInput[] = [];
  for (const ff of familyFactors) {
    for (const itemId of itemIds) {
      const same = existing.find((f) => f.itemId === itemId && sameRef(f, ff));
      if (same?.familyFactorId) continue;
      if (same) await tx.scope3ItemFactor.update({ where: { id: same.id }, data: { familyFactorId: ff.id, ownAmount: true } });
      else create.push({ itemId, familyFactorId: ff.id, amount: ff.amount, amountFormula: ff.amountFormula, ...refOf(ff) });
    }
  }
  if (create.length) await tx.scope3ItemFactor.createMany({ data: create });
}

const familySchema = z.object({ name: z.string().trim().min(1, "Angiv et navn, fx Chips").max(120) });

/** Opret eller omdøb en varekategori */
export async function saveScope3Family(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const id = str(fd, "id");
  const ctx = id ? await scope3FamilyAccess(orgId, id) : await scope3SupplierAccess(orgId, str(fd, "supplierId"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const parsed = familySchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const clash = await db.scope3ItemFamily.findFirst({ where: { supplierId: ctx.supplier.id, name: { equals: parsed.data.name, mode: "insensitive" }, NOT: id ? { id } : undefined } });
  if (clash) return { fieldErrors: { name: "Leverandøren har allerede en varekategori med det navn." } };
  const f = id ? await db.scope3ItemFamily.update({ where: { id }, data: parsed.data }) : await db.scope3ItemFamily.create({ data: { ...parsed.data, supplierId: ctx.supplier.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: id ? "scope3.family.update" : "scope3.family.create", entityType: "Scope3ItemFamily", entityId: f.id, data: { name: f.name } });
  refresh(orgId);
  return { ok: id ? "Varekategorien er gemt." : `Varekategorien "${f.name}" er oprettet.`, id: f.id };
}

/** Slet en varekategori. Varerne beholder faktorerne som deres egne. */
/** Begrundelse for varekategoriens faktorvalg */
export async function saveScope3FamilyNote(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await scope3FamilyAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const note = str(fd, "note").slice(0, 2000) || null;
  await db.scope3ItemFamily.update({ where: { id: ctx.family.id }, data: { note } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.family.note", entityType: "Scope3ItemFamily", entityId: ctx.family.id, data: { name: ctx.family.name } });
  refresh(orgId);
  return { ok: "Noten er gemt." };
}

export async function deleteScope3Family(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await scope3FamilyAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  await db.$transaction([
    db.scope3ItemFactor.updateMany({ where: { familyFactor: { familyId: ctx.family.id } }, data: { familyFactorId: null, ownAmount: false } }),
    db.scope3ItemFamily.delete({ where: { id: ctx.family.id } }),
  ]);
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.family.delete", entityType: "Scope3ItemFamily", entityId: ctx.family.id, data: { name: ctx.family.name } });
  refresh(orgId);
  return { ok: `"${ctx.family.name}" er slettet. Varerne beholder faktorerne.` };
}

/**
 * Flyt de markerede varer til en varekategori (eller ud af den med familyId ""). familyId "new" opretter en ny
 * med navnet i newName. Varerne mister faktorerne fra deres tidligere varekategori og får den nyes.
 */
export async function assignScope3Family(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await scope3SupplierAccess(orgId, str(fd, "supplierId"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const supplierId = ctx.supplier.id;
  const ids = [...new Set(fd.getAll("itemIds").map(String))];
  const items = await db.scope3Item.findMany({ where: { id: { in: ids }, supplierId, archivedAt: null }, select: { id: true } });
  if (!items.length) return { error: "Markér de varer, der skal flyttes." };
  const itemIds = items.map((i) => i.id);

  let familyId: string | null = str(fd, "familyId") || null;
  let familyName: string | null = null;
  if (familyId === "new") {
    const parsed = familySchema.safeParse({ name: fd.get("newName") });
    if (!parsed.success) return { fieldErrors: { newName: parsed.error.issues[0]?.message ?? "Angiv et navn" } };
    const existing = await db.scope3ItemFamily.findFirst({ where: { supplierId, name: { equals: parsed.data.name, mode: "insensitive" } } });
    const f = existing ?? (await db.scope3ItemFamily.create({ data: { supplierId, name: parsed.data.name } }));
    familyId = f.id;
    familyName = f.name;
  } else if (familyId) {
    const f = await db.scope3ItemFamily.findFirst({ where: { id: familyId, supplierId } });
    if (!f) return { error: "Varekategorien findes ikke." };
    familyName = f.name;
  }

  await db.$transaction(
    async (tx) => {
      // Faktorer fra en anden varekategori forsvinder; varer, der allerede er i målet, røres ikke
      // (NOT familyId = X ville udelukke varer uden varekategori, fordi NULL ikke sammenlignes)
      const notInTarget = familyId ? { OR: [{ familyId: null }, { familyId: { not: familyId } }] } : { familyId: { not: null } };
      const moving = (await tx.scope3Item.findMany({ where: { id: { in: itemIds }, ...notInTarget }, select: { id: true } })).map((i) => i.id);
      if (!moving.length) return;
      await tx.scope3ItemFactor.deleteMany({ where: { itemId: { in: moving }, familyFactorId: { not: null } } });
      await tx.scope3Item.updateMany({ where: { id: { in: moving } }, data: { familyId } });
      if (familyId) await linkFamilyFactors(tx, moving, await tx.scope3FamilyFactor.findMany({ where: { familyId } }));
    },
    { timeout: 30_000 },
  );
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.family.assign", entityType: "Scope3Supplier", entityId: supplierId, data: { family: familyName, items: itemIds.length } });
  refresh(orgId);
  const n = itemIds.length === 1 ? "1 vare" : `${itemIds.length} varer`;
  return { ok: familyName ? `${n} er flyttet til ${familyName}.` : `${n} er taget ud af varekategorien.` };
}

export async function addScope3FamilyFactor(input: { orgId: string; familyId: string; kind: FactorKind; factorId: string }): Promise<ActionState> {
  const ctx = await scope3FamilyAccess(input.orgId, input.familyId);
  if (!ctx?.canEdit) return NO_ACCESS;
  const ref = await factorRefFor(input.orgId, input.kind, input.factorId);
  if (!ref) return { error: "Faktoren findes ikke." };
  if (await db.scope3FamilyFactor.count({ where: { familyId: ctx.family.id, ...ref } })) return { ok: "Faktoren er allerede på varekategorien." };
  const ff = await db.$transaction(async (tx) => {
    const ff = await tx.scope3FamilyFactor.create({ data: { familyId: ctx.family.id, amount: 1, ...ref } });
    const items = await tx.scope3Item.findMany({ where: { familyId: ctx.family.id }, select: { id: true } });
    await linkFamilyFactors(tx, items.map((i) => i.id), [ff]);
    return ff;
  });
  await audit({ organizationId: input.orgId, userId: ctx.user.id, action: "scope3.family.factor.add", entityType: "Scope3FamilyFactor", entityId: ff.id, data: { family: ctx.family.name, kind: input.kind } });
  refresh(input.orgId);
  return { ok: "Faktoren er tilføjet til alle varer i varekategorien." };
}

async function familyFactorAccess(orgId: string, id: string) {
  const f = await db.scope3FamilyFactor.findUnique({ where: { id } });
  if (!f) return null;
  const ctx = await scope3FamilyAccess(orgId, f.familyId);
  return ctx ? { ...ctx, factor: f } : null;
}

/** Standardmængden pr. vare. Følges af alle varer, der ikke har fået deres egen mængde. */
export async function saveScope3FamilyFactorAmount(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await familyFactorAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  const parsed = parseAmount(str(fd, "amount"));
  if ("error" in parsed) return { fieldErrors: { amount: parsed.error } };
  if (parsed.amount === null) return { fieldErrors: { amount: "Angiv et tal på 0 eller derover, eller et regnestykke som =8*0,180" } };
  const data = { amount: parsed.amount, amountFormula: parsed.amountFormula };
  await db.$transaction([
    db.scope3FamilyFactor.update({ where: { id: ctx.factor.id }, data }),
    db.scope3ItemFactor.updateMany({ where: { familyFactorId: ctx.factor.id, ownAmount: false }, data }),
  ]);
  refresh(orgId);
  return { ok: "Gemt." };
}

/** Fjerner faktoren fra varekategorien og dermed fra alle dens varer */
export async function removeScope3FamilyFactor(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await familyFactorAccess(orgId, str(fd, "id"));
  if (!ctx?.canEdit) return NO_ACCESS;
  await db.scope3FamilyFactor.delete({ where: { id: ctx.factor.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.family.factor.remove", entityType: "Scope3FamilyFactor", entityId: ctx.factor.id, data: { family: ctx.family.name } });
  refresh(orgId);
  return { ok: "Faktoren er fjernet fra varekategorien og dens varer." };
}
