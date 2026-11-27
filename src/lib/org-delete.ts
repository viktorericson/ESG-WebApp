import "server-only";
import { db } from "./db";
import { storage } from "./storage";

export type DeletedOrganization = { name: string; companies: number; memberships: number; files: number };

/**
 * Sletter en koncern med alt indhold: selskaber, lokationer, år, rapporter, modulsvar, kommentarer, adgange,
 * invitationer, egne faktorsæt, PCF og filer. Kan ikke fortrydes. Brugerne selv bevares (de kan have adgang
 * til andre koncerner); de mister blot adgangen til denne.
 *
 * De fleste rækker forsvinder via kaskadesletning fra koncernen. Undtagelser, der blokerer, ryddes først:
 * rapporter (henviser til det rapporterende selskab) og PCF's faktortildelinger, komponenter og underlokationer
 * (henviser til egne faktorer, leverandører og typer).
 */
export async function deleteOrganization(orgId: string): Promise<DeletedOrganization | null> {
  const org = await db.organization.findUnique({
    where: { id: orgId },
    select: { name: true, logoKey: true, coverKey: true, _count: { select: { companies: true, memberships: true } } },
  });
  if (!org) return null;

  const company = { company: { organizationId: orgId } };
  const [attachments, images, scope3Docs] = await Promise.all([
    db.attachment.findMany({ where: { moduleData: company }, select: { storageKey: true } }),
    db.reportImage.findMany({ where: { report: { period: { organizationId: orgId } } }, select: { storageKey: true } }),
    db.scope3Document.findMany({ where: { supplier: company }, select: { storageKey: true } }),
  ]);
  const keys = [org.logoKey, org.coverKey, ...attachments.map((a) => a.storageKey), ...images.map((i) => i.storageKey), ...scope3Docs.map((d) => d.storageKey)].filter((k): k is string => !!k);

  await db.$transaction(
    async (tx) => {
      await tx.pcfFactorAssignment.deleteMany({
        where: {
          OR: [
            { customFactor: { organizationId: orgId } },
            { component: { supplier: company } },
            { sourceAssignment: { OR: [{ site: company }, { inventory: { site: company } }] } },
            { flowLine: { flow: { product: company } } },
          ],
        },
      });
      await tx.pcfComponent.deleteMany({ where: { supplier: company } });
      // Faktorer på scope 3-varer kan pege på koncernens egne faktorer (Restrict)
      await tx.scope3ItemFactor.deleteMany({ where: { item: { supplier: company } } });
      await tx.scope3FamilyFactor.deleteMany({ where: { family: { supplier: company } } });
      await tx.pcfSite.deleteMany({ where: company });
      await tx.report.deleteMany({ where: { period: { organizationId: orgId } } });
      await tx.organization.delete({ where: { id: orgId } });
    },
    { timeout: 60_000, maxWait: 20_000 },
  );

  // Filerne fjernes først, når databasen er ryddet – en fejl her efterlader højst forældreløse filer, aldrig huller i data
  await Promise.all(keys.map((k) => storage.delete(k).catch(() => undefined)));

  return { name: org.name, companies: org._count.companies, memberships: org._count.memberships, files: keys.length };
}
