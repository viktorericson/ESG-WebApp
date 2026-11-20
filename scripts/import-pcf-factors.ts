/**
 * Importerer et PCF-faktorbibliotek som en ny version (bliver den aktuelle).
 *
 *   npm run pcf:factors -- <klimakompasset|br18|bcd> <fil.xlsx> --version "2025 v1"
 *
 * Eksempler:
 *   npm run pcf:factors -- klimakompasset data/factors/klimakompasset_emissionsfaktorark_2015-2035_2024_v5.xlsx --version "2024 v5"
 *   npm run pcf:factors -- br18 data/factors/br18_tabel-7_2025.xlsx --version "2025"
 *   npm run pcf:factors -- bcd data/factors/den-store-klimadatabase_v1.2_DK.xlsx --version "1.2"
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import type { PcfLibrary } from "../src/generated/prisma/enums";
import { importLibrary, readWorkbook } from "../src/lib/pcf/factor-store";

const LIBS: Record<string, PcfLibrary> = { klimakompasset: "KLIMAKOMPASSET", kk: "KLIMAKOMPASSET", br18: "BR18", bcd: "BCD" };

async function main() {
  const [libArg, file] = process.argv.slice(2);
  const library = LIBS[libArg?.toLowerCase() ?? ""];
  const vi = process.argv.indexOf("--version");
  const version = vi > -1 ? process.argv[vi + 1] : undefined;
  if (!library || !file || !version) throw new Error('Brug: npm run pcf:factors -- <klimakompasset|br18|bcd> <fil.xlsx> --version "navn"');

  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try {
    const wb = await readWorkbook(file);
    const r = await importLibrary(db, library, wb, { version, fileName: file.split("/").pop() });
    console.log(`Importeret ${r.rows} faktorer i "${r.label}" (${r.versionId}) – nu den aktuelle version`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
