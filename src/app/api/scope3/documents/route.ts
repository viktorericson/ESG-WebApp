import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { orgPeriod, scope3SupplierAccess } from "@/lib/scope3/access";
import { ALLOWED_TYPES, MAX_UPLOAD_BYTES, storage } from "@/lib/storage";
import { generateToken } from "@/lib/tokens";

/** Upload af et leverandørdokument (fx købsoversigt) til et rapporteringsår */
export async function POST(req: Request) {
  const fd = await req.formData();
  const get = (k: string) => String(fd.get(k) ?? "");
  const file = fd.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Ingen fil" }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "Filen er større end 20 MB" }, { status: 413 });
  if (!ALLOWED_TYPES[file.type]) return NextResponse.json({ error: "Filtypen understøttes ikke (PDF, billeder, Excel, Word, CSV)" }, { status: 415 });

  const orgId = get("orgId");
  const ctx = await scope3SupplierAccess(orgId, get("supplierId"));
  if (!ctx?.canEdit) return NextResponse.json({ error: "Ingen adgang" }, { status: 403 });
  const period = await orgPeriod(orgId, get("periodId"));
  if (!period) return NextResponse.json({ error: "Ukendt rapporteringsår" }, { status: 400 });

  const storageKey = `${orgId}/${generateToken(18).replace(/[^a-zA-Z0-9_-]/g, "")}`;
  await storage.put(storageKey, Buffer.from(await file.arrayBuffer()), file.type);
  const doc = await db.scope3Document.create({
    data: { supplierId: ctx.supplier.id, periodId: period.id, filename: file.name.slice(0, 255), contentType: file.type, size: file.size, storageKey, uploadedById: ctx.user.id },
  });
  await audit({ organizationId: orgId, userId: ctx.user.id, action: "scope3.document.upload", entityType: "Scope3Document", entityId: doc.id, data: { supplier: ctx.supplier.name, filename: doc.filename } });
  return NextResponse.json({ id: doc.id, filename: doc.filename, size: doc.size, createdAt: doc.createdAt });
}
