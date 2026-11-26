import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { scope3SupplierAccess } from "@/lib/scope3/access";
import { storage } from "@/lib/storage";

async function load(id: string) {
  const doc = await db.scope3Document.findUnique({ where: { id }, include: { supplier: { include: { company: { select: { organizationId: true } } } } } });
  if (!doc) return null;
  const ctx = await scope3SupplierAccess(doc.supplier.company.organizationId, doc.supplierId);
  return ctx ? { doc, ctx } : null;
}

export async function GET(_req: Request, ctx: RouteContext<"/api/scope3/documents/[id]">) {
  const found = await load((await ctx.params).id);
  if (!found) return new NextResponse("Ikke fundet", { status: 404 });
  const data = await storage.get(found.doc.storageKey);
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": found.doc.contentType,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(found.doc.filename)}`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function DELETE(_req: Request, ctx: RouteContext<"/api/scope3/documents/[id]">) {
  const found = await load((await ctx.params).id);
  if (!found) return NextResponse.json({ error: "Ikke fundet" }, { status: 404 });
  if (!found.ctx.canEdit) return NextResponse.json({ error: "Ingen adgang" }, { status: 403 });
  await db.scope3Document.delete({ where: { id: found.doc.id } });
  await storage.delete(found.doc.storageKey);
  await audit({ organizationId: found.doc.supplier.company.organizationId, userId: found.ctx.user.id, action: "scope3.document.delete", entityType: "Scope3Document", entityId: found.doc.id, data: { filename: found.doc.filename } });
  return NextResponse.json({ ok: true });
}
