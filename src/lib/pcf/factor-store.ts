/**
 * Gemmer en import af et faktorbibliotek som en ny version. Tager PrismaClient som argument, så både
 * admin-upload (appens db) og kommandolinjescriptet kan bruge den. Ingen "server-only", af samme grund.
 */
import ExcelJS from "exceljs";
import type { PrismaClient } from "@/generated/prisma/client";
import type { PcfLibrary } from "@/generated/prisma/enums";
import { LIBRARY_INFO, LIBRARY_LABELS, parseBCD, parseBR18, parseKlimakompasset } from "./factor-import";

const CHUNK = 1000;

export async function readWorkbook(data: ArrayBuffer | Buffer | string) {
  const wb = new ExcelJS.Workbook();
  if (typeof data === "string") await wb.xlsx.readFile(data);
  else await wb.xlsx.load(data as ArrayBuffer);
  return wb;
}

export type ImportResult = { versionId: string; rows: number; label: string };

/**
 * Importerer et bibliotek. Findes versionen allerede, erstattes dens faktorer, medmindre de er knyttet til
 * PCF-linjer (så skal der bruges et nyt versionsnavn). Den importerede version bliver den aktuelle.
 */
export async function importLibrary(db: PrismaClient, library: PcfLibrary, wb: ExcelJS.Workbook, opts: { version: string; fileName?: string | null }): Promise<ImportResult> {
  const version = opts.version.trim();
  if (!version) throw new Error("Angiv et versionsnavn, fx \"2025 v1\".");
  const info = LIBRARY_INFO[library];

  const parsed =
    library === "KLIMAKOMPASSET" ? { kk: parseKlimakompasset(wb) } : library === "BR18" ? { br18: parseBR18(wb) } : { bcd: parseBCD(wb) };
  const rowCount = parsed.kk?.length ?? parsed.br18?.length ?? parsed.bcd?.length ?? 0;

  const existing = await db.pcfLibraryVersion.findUnique({ where: { library_version: { library, version } } });
  if (existing) {
    const inVersion = { OR: [{ kkFactor: { versionId: existing.id } }, { br18Factor: { versionId: existing.id } }, { bcdFactor: { versionId: existing.id } }] };
    const [used, usedScope3, usedFamilies] = await Promise.all([
      db.pcfFactorAssignment.count({ where: inVersion }),
      db.scope3ItemFactor.count({ where: inVersion }),
      db.scope3FamilyFactor.count({ where: inVersion }),
    ]);
    if (used > 0) throw new Error(`Version "${version}" bruges allerede af ${used} PCF-linje(r). Importér med et nyt versionsnavn.`);
    if (usedFamilies > 0) throw new Error(`Version "${version}" bruges allerede af ${usedFamilies} scope 3-varekategori(er). Importér med et nyt versionsnavn.`);
    if (usedScope3 > 0) throw new Error(`Version "${version}" bruges allerede af ${usedScope3} scope 3-vare(r). Importér med et nyt versionsnavn.`);
  }

  const v = await db.$transaction(
    async (tx) => {
      const ver = existing
        ? await tx.pcfLibraryVersion.update({ where: { id: existing.id }, data: { fileName: opts.fileName ?? null, rowCount, importedAt: new Date() } })
        : await tx.pcfLibraryVersion.create({ data: { library, version, fileName: opts.fileName ?? null, rowCount, attribution: info.attribution, sourceUrl: info.sourceUrl } });
      const versionId = ver.id;
      if (parsed.kk) {
        await tx.pcfFactorKK.deleteMany({ where: { versionId } });
        for (let i = 0; i < parsed.kk.length; i += CHUNK) await tx.pcfFactorKK.createMany({ data: parsed.kk.slice(i, i + CHUNK).map((r) => ({ ...r, versionId })) });
      }
      if (parsed.br18) {
        await tx.pcfFactorBR18.deleteMany({ where: { versionId } });
        for (let i = 0; i < parsed.br18.length; i += CHUNK) await tx.pcfFactorBR18.createMany({ data: parsed.br18.slice(i, i + CHUNK).map((r) => ({ ...r, versionId })) });
      }
      if (parsed.bcd) {
        await tx.pcfFactorBCD.deleteMany({ where: { versionId } });
        for (let i = 0; i < parsed.bcd.length; i += CHUNK) await tx.pcfFactorBCD.createMany({ data: parsed.bcd.slice(i, i + CHUNK).map((r) => ({ ...r, versionId })) });
      }
      await tx.pcfLibraryVersion.updateMany({ where: { library, NOT: { id: versionId } }, data: { isCurrent: false } });
      return tx.pcfLibraryVersion.update({ where: { id: versionId }, data: { isCurrent: true } });
    },
    { timeout: 120_000 },
  );
  return { versionId: v.id, rows: rowCount, label: `${LIBRARY_LABELS[library]} ${version}` };
}
