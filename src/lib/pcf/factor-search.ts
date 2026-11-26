import "server-only";
import { z } from "zod";
import { db } from "@/lib/db";
import { searchTerms, viewBCD, viewBR18, viewCustom, viewKK, type FactorView } from "./factors";

export const searchSchema = z.object({
  orgId: z.string().min(1),
  kind: z.enum(["KLIMAKOMPASSET", "BR18", "BCD", "CUSTOM"]),
  q: z.string().max(100).default(""),
  country: z.string().max(40).optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

export type FactorSearch = z.input<typeof searchSchema>;
export type FactorSearchResult = { results: FactorView[]; countries: string[]; years: number[] };

/**
 * Søger i ét bibliotek (aktuel version) eller i koncernens egne faktorer. Højst 60 resultater.
 * Kalderen har tjekket adgang til koncernen.
 */
export async function searchFactorLibrary(p: z.output<typeof searchSchema>): Promise<FactorSearchResult> {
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
