import { NextResponse } from "next/server";
import { scope3SupplierAccess } from "@/lib/scope3/access";
import { ImportFileError, readImportFile } from "@/lib/scope3/item-import-read";

const MAX_BYTES = 10 * 1024 * 1024;

/** Læser et regneark til import af varer og sender rækkerne tilbage, så brugeren kan vælge kolonner */
export async function POST(req: Request) {
  const fd = await req.formData();
  const ctx = await scope3SupplierAccess(String(fd.get("orgId") ?? ""), String(fd.get("supplierId") ?? ""));
  if (!ctx?.canEdit) return NextResponse.json({ error: "Ingen adgang" }, { status: 403 });
  const file = fd.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Vælg en fil" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "Filen må højst fylde 10 MB" }, { status: 413 });
  try {
    return NextResponse.json({ rows: await readImportFile(file) });
  } catch (e) {
    const message = e instanceof ImportFileError ? e.message : "Filen kunne ikke læses. Upload en .xlsx- eller .csv-fil.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
