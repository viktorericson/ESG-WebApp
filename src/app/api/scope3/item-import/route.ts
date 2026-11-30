import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { orgPeriod, scope3SupplierAccess } from "@/lib/scope3/access";
import { MAX_IMPORT_ROWS, planImport, WORKSPACE_NAME_MAX } from "@/lib/scope3/item-import";
import { copyFactorsFromNamesakes, resolveScope3Workspace } from "@/lib/scope3/workspaces";

const col = z.number().int().min(0).max(500);
const body = z.object({
  orgId: z.string().min(1),
  supplierId: z.string().min(1),
  periodId: z.string().min(1),
  rows: z
    .array(z.array(z.union([z.string().max(2000), z.number(), z.null()])).max(500))
    .min(1)
    .max(MAX_IMPORT_ROWS + 1),
  mapping: z.object({
    headerRow: z.number().int().min(0).max(50).nullable(),
    name: col,
    unit: col.nullable(),
    unitDefault: z.string().max(30),
    quantity: col.nullable(),
    group: col.nullable(),
  }),
  /** Eksisterende workspace (id) eller "new" med newWorkspace som navn */
  workspaceId: z.string().min(1),
  newWorkspace: z.string().max(WORKSPACE_NAME_MAX).optional(),
  duplicates: z.enum(["add", "replace"]),
});

const key = (s: string) => s.trim().toLowerCase();

/**
 * Importerer en leverandørs varer fra de rækker, import-dialogen har læst, til et nyt eller eksisterende
 * workspace. Planen beregnes igen her ud fra databasens aktuelle varer og grupper. Nye varer oprettes; varer med
 * samme navn i workspacet får årets mængde lagt til eller overskrevet; ukendte varegrupper oprettes i kategori 1.
 * Alt eller intet.
 */
export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Ugyldig import" }, { status: 400 });
  const { orgId, supplierId, periodId, rows, mapping, duplicates } = parsed.data;
  const ctx = await scope3SupplierAccess(orgId, supplierId);
  if (!ctx?.canEdit) return NextResponse.json({ error: "Ingen adgang" }, { status: 403 });
  const period = await orgPeriod(orgId, periodId);
  if (!period) return NextResponse.json({ error: "Ukendt rapporteringsår" }, { status: 400 });

  const result = await db.$transaction(
    async (tx) => {
      const workspace = await resolveScope3Workspace(tx, supplierId, parsed.data.workspaceId, parsed.data.newWorkspace);
      if (!workspace) return null;
      const [items, groups] = await Promise.all([
        tx.scope3Item.findMany({ where: { supplierId, workspaceId: workspace.id, archivedAt: null }, select: { id: true, name: true } }),
        tx.scope3Group.findMany({ where: { organizationId: orgId }, select: { id: true, name: true } }),
      ]);
      const plan = planImport(rows, mapping, items, groups);
      if (plan.lines.length === 0) throw new EmptyImport();

      const created = plan.newGroups.length
        ? await tx.scope3Group.createManyAndReturn({ data: plan.newGroups.map((name) => ({ organizationId: orgId, name, category: 1 })), select: { id: true, name: true } })
        : [];
      const groupId = new Map([...groups, ...created].map((g) => [key(g.name), g.id]));

      const fresh = plan.lines.filter((l) => !l.existingId);
      const newItems = fresh.length
        ? await tx.scope3Item.createManyAndReturn({
            data: fresh.map((l) => ({ supplierId, workspaceId: workspace.id, name: l.name, unit: l.unit, groupId: l.group ? (groupId.get(key(l.group)) ?? null) : null })),
            select: { id: true, name: true },
          })
        : [];
      const itemId = new Map(newItems.map((i) => [key(i.name), i.id]));
      const withFactors = await copyFactorsFromNamesakes(tx, supplierId, newItems);

      let quantities = plan.lines.flatMap((l) => (l.quantity === null ? [] : [{ itemId: l.existingId ?? itemId.get(key(l.name))!, periodId, quantity: l.quantity }]));
      if (duplicates === "add" && quantities.length) {
        const before = await tx.scope3ItemQuantity.findMany({ where: { periodId, itemId: { in: quantities.map((q) => q.itemId) } }, select: { itemId: true, quantity: true } });
        const had = new Map(before.map((q) => [q.itemId, q.quantity]));
        quantities = quantities.map((q) => ({ ...q, quantity: (had.get(q.itemId) ?? 0) + q.quantity }));
      }
      if (quantities.length) {
        await tx.scope3ItemQuantity.deleteMany({ where: { periodId, itemId: { in: quantities.map((q) => q.itemId) } } });
        await tx.scope3ItemQuantity.createMany({ data: quantities });
      }
      return { plan, workspace, withFactors, created: newItems.length, updated: plan.lines.length - fresh.length };
    },
    { timeout: 30_000 },
  ).catch((e) => {
    if (e instanceof EmptyImport) return "empty" as const;
    throw e;
  });

  if (result === "empty") return NextResponse.json({ error: "Filen indeholder ingen varer, der kan importeres." }, { status: 400 });
  if (!result) return NextResponse.json({ error: "Workspacet findes ikke længere." }, { status: 400 });
  const { plan, workspace, withFactors, created, updated } = result;
  await audit({
    organizationId: orgId,
    userId: ctx.user.id,
    action: "scope3.item.import",
    entityType: "Scope3Supplier",
    entityId: supplierId,
    data: { year: period.year, workspace: workspace.name, duplicates, created, updated, withFactors, skipped: plan.skipped.length, newGroups: plan.newGroups },
  });
  revalidatePath(`/org/${orgId}`, "layout");
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
  const parts = [n(created, "ny vare", "nye varer"), `${updated} ${duplicates === "add" ? "lagt til" : "overskrevet"}`];
  if (withFactors) parts.push(`${n(withFactors, "ny vare", "nye varer")} fik faktorer fra en vare med samme navn`);
  if (plan.newGroups.length) parts.push(n(plan.newGroups.length, "ny varegruppe", "nye varegrupper"));
  if (plan.skipped.length) parts.push(n(plan.skipped.length, "række sprunget over", "rækker sprunget over"));
  return NextResponse.json({ ok: `Importeret til ${workspace.name}: ${parts.join(", ")}.` });
}

/** Ruller transaktionen tilbage (fx et nyt workspace), når filen ikke har nogen varer */
class EmptyImport extends Error {}
