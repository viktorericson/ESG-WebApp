import { NextResponse } from "next/server";
import { z } from "zod";
import { adminLog, requirePlatformAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { importLibrary, readWorkbook } from "@/lib/pcf/factor-store";

const MAX_BYTES = 20 * 1024 * 1024;
const library = z.enum(["KLIMAKOMPASSET", "BR18", "BCD"]);

/** Platform-admin uploader en ny version af et PCF-faktorbibliotek (xlsx) */
export async function POST(req: Request) {
  const admin = await requirePlatformAdmin();
  const fd = await req.formData();
  const lib = library.safeParse(fd.get("library"));
  const version = String(fd.get("version") ?? "").trim();
  const file = fd.get("file");
  if (!lib.success) return NextResponse.json({ error: "Vælg bibliotek" }, { status: 400 });
  if (!version) return NextResponse.json({ error: "Angiv et versionsnavn" }, { status: 400 });
  if (!(file instanceof File)) return NextResponse.json({ error: "Vælg en Excel-fil" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Filen må højst fylde 20 MB" }, { status: 413 });

  let wb;
  try {
    wb = await readWorkbook(await file.arrayBuffer());
  } catch {
    return NextResponse.json({ error: "Filen kunne ikke læses. Upload den originale .xlsx-fil." }, { status: 400 });
  }
  try {
    const r = await importLibrary(db, lib.data, wb, { version, fileName: file.name });
    await adminLog({ actorId: admin.id, action: "pcf.factors.import", targetType: "PcfLibraryVersion", targetId: r.versionId, data: { library: lib.data, version, rows: r.rows } });
    return NextResponse.json({ ok: `Importeret ${r.rows.toLocaleString("da-DK")} faktorer i ${r.label}.` });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Filen kunne ikke læses som Excel" }, { status: 400 });
  }
}
