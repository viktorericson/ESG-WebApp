"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { PcfSource } from "@/generated/prisma/enums";
import { adminLog, requirePlatformAdmin } from "@/lib/admin";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { requirePcfAccess } from "@/lib/pcf/access";
import { searchTerms, viewBCD, viewBR18, viewCustom, viewKK, type FactorKind, type FactorView } from "@/lib/pcf/factors";
import { PCF_SOURCES } from "@/lib/pcf/masterdata";
import { parseDanishNumber } from "@/lib/pcf/number";
import { fieldErrors, type ActionState } from "@/lib/validation";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const NO_ACCESS: ActionState = { error: "Du har ikke adgang til at ændre CO2-faktorer for dette selskab." };

// ---------- Biblioteksversioner (platform-admin) ----------

export async function setCurrentPcfLibraryVersion(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requirePlatformAdmin();
  const v = await db.pcfLibraryVersion.findUnique({ where: { id: str(fd, "id") } });
  if (!v) return { error: "Versionen findes ikke." };
  await db.$transaction([
    db.pcfLibraryVersion.updateMany({ where: { library: v.library }, data: { isCurrent: false } }),
    db.pcfLibraryVersion.update({ where: { id: v.id }, data: { isCurrent: true } }),
  ]);
  await adminLog({ actorId: admin.id, action: "pcf.factors.current", targetType: "PcfLibraryVersion", targetId: v.id, data: { library: v.library, version: v.version } });
  revalidatePath("/admin/pcf-factors");
  return { ok: `${v.version} er nu den aktuelle version.` };
}

// ---------- Søgning ----------

const searchSchema = z.object({
  orgId: z.string().min(1),
  kind: z.enum(["KLIMAKOMPASSET", "BR18", "BCD", "CUSTOM"]),
  q: z.string().max(100).default(""),
  country: z.string().max(40).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export type FactorSearch = z.input<typeof searchSchema>;

/** Søger i ét bibliotek (aktuel version) eller i koncernens egne faktorer. Højst 60 resultater. */
export async function searchPcfFactors(input: FactorSearch): Promise<{ results: FactorView[]; countries: string[]; years: number[] }> {
  const p = searchSchema.parse(input);
  await requirePcfAccess(p.orgId);
  const terms = searchTerms(p.q);
  const take = 60;
  const ilike = (field: string, t: string) => ({ [field]: { contains: t, mode: "insensitive" as const } });

  if (p.kind === "CUSTOM") {
    const rows = await db.pcfCustomFactor.findMany({
      where: { organizationId: p.orgId, AND: terms.map((t) => ({ OR: ["name", "category", "unit"].map((f) => ilike(f, t)) })) },
      orderBy: { name: "asc" },
      take,
    });
    return { results: rows.map(viewCustom), countries: [], years: [] };
  }

  const version = await db.pcfLibraryVersion.findFirst({ where: { library: p.kind, isCurrent: true } });
  if (!version) return { results: [], countries: [], years: [] };

  if (p.kind === "KLIMAKOMPASSET") {
    const [yearsRaw, countriesRaw] = await Promise.all([
      db.pcfFactorKK.findMany({ where: { versionId: version.id }, distinct: ["year"], select: { year: true }, orderBy: { year: "asc" } }),
      db.pcfFactorKK.findMany({ where: { versionId: version.id }, distinct: ["country"], select: { country: true }, orderBy: { country: "asc" } }),
    ]);
    const years = yearsRaw.map((y) => y.year);
    const year = p.year && years.includes(p.year) ? p.year : (years.find((y) => y === new Date().getFullYear()) ?? years.at(-1));
    const rows = await db.pcfFactorKK.findMany({
      where: {
        versionId: version.id,
        year,
        country: p.country || "Danmark",
        AND: terms.map((t) => ({ OR: ["key", "mainCategory", "category", "parameter1", "parameter2"].map((f) => ilike(f, t)) })),
      },
      orderBy: [{ mainCategory: "asc" }, { category: "asc" }, { parameter1: "asc" }, { parameter2: "asc" }],
      take,
    });
    return { results: rows.map(viewKK), countries: countriesRaw.map((c) => c.country).filter(Boolean), years };
  }

  if (p.kind === "BR18") {
    const rows = await db.pcfFactorBR18.findMany({
      where: { versionId: version.id, AND: terms.map((t) => ({ OR: ["nameDk", "nameOrig", "code", "dataType"].map((f) => ilike(f, t)) })) },
      orderBy: { nameDk: "asc" },
      take,
    });
    return { results: rows.map(viewBR18), countries: [], years: [] };
  }

  const countriesRaw = await db.pcfFactorBCD.findMany({ where: { versionId: version.id }, distinct: ["country"], select: { country: true }, orderBy: { country: "asc" } });
  const rows = await db.pcfFactorBCD.findMany({
    where: { versionId: version.id, country: p.country || "DK", AND: terms.map((t) => ({ OR: ["nameDk", "nameEn", "category", "categoryDk", "code"].map((f) => ilike(f, t)) })) },
    orderBy: { nameDk: "asc" },
    take,
  });
  return { results: rows.map(viewBCD), countries: countriesRaw.map((c) => c.country), years: [] };
}

// ---------- Tildeling ----------

const lineSchema = z.union([
  z.object({ sourceAssignmentId: z.string().min(1) }),
  z.object({ flowLineId: z.string().min(1) }),
  z.object({ componentId: z.string().min(1), source: z.enum(PCF_SOURCES) }),
]);
export type PcfLine = z.infer<typeof lineSchema>;

/** Selskabet, som en PCF-linje hører til (slås op i databasen) */
async function lineCompany(line: PcfLine) {
  if ("flowLineId" in line) {
    const l = await db.pcfFlowLine.findUnique({ where: { id: line.flowLineId }, select: { flow: { select: { product: { select: { companyId: true } } } } } });
    return l?.flow.product.companyId ?? null;
  }
  if ("sourceAssignmentId" in line) {
    const a = await db.pcfSourceAssignment.findUnique({
      where: { id: line.sourceAssignmentId },
      select: { site: { select: { companyId: true } }, inventory: { select: { site: { select: { companyId: true } } } } },
    });
    return a?.site?.companyId ?? a?.inventory?.site.companyId ?? null;
  }
  const c = await db.pcfComponent.findUnique({ where: { id: line.componentId }, select: { sources: true, supplier: { select: { companyId: true } } } });
  return c && c.sources.includes(line.source) ? c.supplier.companyId : null;
}

async function canEditLine(orgId: string, line: PcfLine) {
  const ctx = await requirePcfAccess(orgId);
  const companyId = await lineCompany(line);
  if (!companyId) return { ctx, ok: false as const };
  const company = await db.company.findFirst({ where: { id: companyId, organizationId: orgId }, select: { id: true } });
  return { ctx, ok: !!company && ctx.access.canEditCompany(companyId) };
}

/** Knytter en faktor (fra et bibliotek eller egen) til en linje */
export async function assignPcfFactor(input: { orgId: string; line: PcfLine; kind: FactorKind; factorId: string }): Promise<ActionState> {
  const line = lineSchema.safeParse(input.line);
  if (!line.success) return { error: "Ugyldig linje." };
  const { ctx, ok } = await canEditLine(input.orgId, line.data);
  if (!ok) return NO_ACCESS;

  // Faktoren skal findes (og egne faktorer skal tilhøre koncernen)
  const exists =
    input.kind === "KLIMAKOMPASSET"
      ? await db.pcfFactorKK.count({ where: { id: input.factorId } })
      : input.kind === "BR18"
        ? await db.pcfFactorBR18.count({ where: { id: input.factorId } })
        : input.kind === "BCD"
          ? await db.pcfFactorBCD.count({ where: { id: input.factorId } })
          : await db.pcfCustomFactor.count({ where: { id: input.factorId, organizationId: input.orgId } });
  if (!exists) return { error: "Faktoren findes ikke." };

  const ref: Prisma.PcfFactorAssignmentUncheckedCreateInput = {
    library: input.kind === "CUSTOM" ? null : input.kind,
    kkFactorId: input.kind === "KLIMAKOMPASSET" ? input.factorId : null,
    br18FactorId: input.kind === "BR18" ? input.factorId : null,
    bcdFactorId: input.kind === "BCD" ? input.factorId : null,
    customFactorId: input.kind === "CUSTOM" ? input.factorId : null,
    ...("flowLineId" in line.data
      ? { flowLineId: line.data.flowLineId }
      : "sourceAssignmentId" in line.data
        ? { sourceAssignmentId: line.data.sourceAssignmentId }
        : { componentId: line.data.componentId, componentSource: line.data.source as PcfSource }),
  };
  const dup = await db.pcfFactorAssignment.findFirst({
    where: { flowLineId: ref.flowLineId ?? null, sourceAssignmentId: ref.sourceAssignmentId ?? null, componentId: ref.componentId ?? null, componentSource: ref.componentSource ?? null, kkFactorId: ref.kkFactorId, br18FactorId: ref.br18FactorId, bcdFactorId: ref.bcdFactorId, customFactorId: ref.customFactorId },
  });
  if (dup) return { ok: "Faktoren er allerede knyttet til linjen." };

  const a = await db.pcfFactorAssignment.create({ data: ref });
  await audit({ organizationId: input.orgId, userId: ctx.user.id, action: "pcf.factor.assign", entityType: "PcfFactorAssignment", entityId: a.id, data: { kind: input.kind } });
  revalidatePath(`/org/${input.orgId}/pcf`, "layout");
  return { ok: "Faktoren er tilføjet." };
}

export async function removePcfFactorAssignment(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const a = await db.pcfFactorAssignment.findUnique({ where: { id: str(fd, "id") } });
  if (!a) return { error: "Faktoren er allerede fjernet." };
  const line: PcfLine = a.flowLineId ? { flowLineId: a.flowLineId } : a.sourceAssignmentId ? { sourceAssignmentId: a.sourceAssignmentId } : { componentId: a.componentId!, source: a.componentSource! };
  const { ctx, ok } = await canEditLine(orgId, line);
  if (!ok) return NO_ACCESS;
  await db.pcfFactorAssignment.delete({ where: { id: a.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "pcf.factor.remove", entityType: "PcfFactorAssignment", entityId: a.id });
  revalidatePath(`/org/${orgId}/pcf`, "layout");
  return { ok: "Faktoren er fjernet." };
}

// ---------- Egne faktorer ----------

const num = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const n = parseDanishNumber(v) ?? 0;
    if (!Number.isFinite(n)) {
      ctx.addIssue({ code: "custom", message: "Angiv et tal" });
      return z.NEVER;
    }
    return n;
  });
const optText = z
  .string()
  .optional()
  .transform((v) => (v ?? "").trim() || null);

const customFactorSchema = z
  .object({
    name: z.string().trim().min(1, "Angiv navn"),
    unit: z.string().trim().min(1, "Angiv enhed, fx kg, ton, kWh eller km"),
    category: optText,
    country: optText,
    source: optText,
    scope1: num,
    scope2: num,
    scope3: num,
  })
  .refine((f) => f.scope1 !== 0 || f.scope2 !== 0 || f.scope3 !== 0, { message: "Angiv mindst én scope-værdi", path: ["scope3"] });

export async function savePcfCustomFactor(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  if (!ctx.access.managesAnyCompany) return { error: "Kun koncernadmin og selskabsansvarlige kan oprette egne faktorer." };
  const parsed = customFactorSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { fieldErrors: fieldErrors(parsed.error) };
  const id = str(fd, "id");
  if (id && !(await db.pcfCustomFactor.count({ where: { id, organizationId: orgId } }))) return { error: "Faktoren findes ikke." };
  const f = id ? await db.pcfCustomFactor.update({ where: { id }, data: parsed.data }) : await db.pcfCustomFactor.create({ data: { ...parsed.data, organizationId: orgId } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: id ? "pcf.customFactor.update" : "pcf.customFactor.create", entityType: "PcfCustomFactor", entityId: f.id, data: { name: f.name } });
  revalidatePath(`/org/${orgId}/pcf/factors`);
  return { ok: id ? "Faktoren er gemt." : `Faktoren "${f.name}" er oprettet.` };
}

export async function deletePcfCustomFactor(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const orgId = str(fd, "orgId");
  const ctx = await requirePcfAccess(orgId);
  if (!ctx.access.managesAnyCompany) return NO_ACCESS;
  const f = await db.pcfCustomFactor.findFirst({ where: { id: str(fd, "id"), organizationId: orgId }, include: { _count: { select: { assignments: true } } } });
  if (!f) return { error: "Faktoren findes ikke." };
  if (f._count.assignments > 0) return { error: `"${f.name}" bruges på ${f._count.assignments} linje(r). Fjern den fra linjerne først.` };
  await db.pcfCustomFactor.delete({ where: { id: f.id } });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "pcf.customFactor.delete", entityType: "PcfCustomFactor", entityId: f.id, data: { name: f.name } });
  revalidatePath(`/org/${orgId}/pcf/factors`);
  return { ok: "Faktoren er slettet." };
}
