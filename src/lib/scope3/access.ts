import "server-only";
import { requireOrgAccess } from "@/lib/auth";
import { db } from "@/lib/db";

/**
 * Adgang til et selskabs scope 3-leverandører. Samme regler som selskabets moduler: koncernadmin og
 * læsere ser alt, selskabsansvarlige ser og retter deres egne selskaber. ESG skal være slået til.
 * Returnerer null ved manglende adgang.
 */
export async function scope3CompanyAccess(orgId: string, companyId: string) {
  const ctx = await requireOrgAccess(orgId);
  if (!ctx.organization.esgEnabled) return null;
  const company = await db.company.findFirst({ where: { id: companyId, organizationId: orgId, archivedAt: null } });
  if (!company) return null;
  const canView = ctx.access.canViewAll || ctx.access.managesCompany(companyId);
  if (!canView) return null;
  return { ...ctx, company, canEdit: ctx.access.canEditCompany(companyId) };
}

/** Leverandøren med adgangstjek via dens selskab */
export async function scope3SupplierAccess(orgId: string, supplierId: string) {
  const supplier = await db.scope3Supplier.findUnique({ where: { id: supplierId } });
  if (!supplier) return null;
  const ctx = await scope3CompanyAccess(orgId, supplier.companyId);
  return ctx ? { ...ctx, supplier } : null;
}

/** Varen med adgangstjek via leverandørens selskab */
export async function scope3ItemAccess(orgId: string, itemId: string) {
  const item = await db.scope3Item.findUnique({ where: { id: itemId } });
  if (!item) return null;
  const ctx = await scope3SupplierAccess(orgId, item.supplierId);
  return ctx ? { ...ctx, item } : null;
}

/** Rapporteringsåret skal høre til koncernen */
export async function orgPeriod(orgId: string, periodId: string) {
  return db.reportingPeriod.findFirst({ where: { id: periodId, organizationId: orgId } });
}

/** Varekategorien med adgangstjek via leverandørens selskab */
export async function scope3FamilyAccess(orgId: string, familyId: string) {
  const family = await db.scope3ItemFamily.findUnique({ where: { id: familyId } });
  if (!family) return null;
  const ctx = await scope3SupplierAccess(orgId, family.supplierId);
  return ctx ? { ...ctx, family } : null;
}

export async function scope3WorkspaceAccess(orgId: string, workspaceId: string) {
  const workspace = await db.scope3Workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) return null;
  const ctx = await scope3SupplierAccess(orgId, workspace.supplierId);
  return ctx ? { ...ctx, workspace } : null;
}
