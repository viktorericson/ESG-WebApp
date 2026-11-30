import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { nextWorkspaceName, uniqueName, WORKSPACE_NAME_MAX } from "./item-import";

type Tx = Prisma.TransactionClient | typeof db;

/**
 * Workspacet en vare skal ligge i: et af leverandørens workspaces, "new" for et nyt ("Workspace N" eller det
 * angivne navn) eller tomt = leverandørens første workspace (oprettes, hvis der ikke er nogen).
 */
export async function resolveScope3Workspace(tx: Tx, supplierId: string, choice: string | null, name?: string | null): Promise<{ id: string; name: string } | null> {
  const all = await tx.scope3Workspace.findMany({ where: { supplierId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } });
  if (choice && choice !== "new") return all.find((w) => w.id === choice) ?? null;
  if (!choice && all.length) return all[0];
  const wanted = (name ?? "").trim().slice(0, WORKSPACE_NAME_MAX);
  const names = all.map((w) => w.name);
  return tx.scope3Workspace.create({ data: { supplierId, name: wanted ? uniqueName(wanted, names) : nextWorkspaceName(names) }, select: { id: true, name: true } });
}

/**
 * Nye varer får emissionsfaktorerne (og varekategorien) fra en vare med samme navn i et andet workspace hos
 * leverandøren, fx når "Bolsjer" importeres igen fra en ny fil. Faktorerne kopieres, som de står – også
 * varekategoriens tilknyttede faktorer og egne mængder. Findes navnet flere steder, bruges den nyeste vare, der
 * har faktorer. Returnerer antal varer, der fik faktorer.
 */
export async function copyFactorsFromNamesakes(tx: Tx, supplierId: string, items: { id: string; name: string }[]): Promise<number> {
  if (!items.length) return 0;
  const sources = await tx.scope3Item.findMany({
    where: {
      supplierId,
      archivedAt: null,
      id: { notIn: items.map((i) => i.id) },
      name: { in: [...new Set(items.map((i) => i.name.trim()))], mode: "insensitive" },
      OR: [{ familyId: { not: null } }, { factors: { some: {} } }],
    },
    orderBy: { createdAt: "desc" },
    include: { factors: { orderBy: { createdAt: "asc" } } },
  });
  const byName = new Map<string, (typeof sources)[number]>();
  for (const s of sources) if (!byName.has(nameKey(s.name))) byName.set(nameKey(s.name), s);

  const data: Prisma.Scope3ItemFactorCreateManyInput[] = [];
  let copied = 0;
  for (const it of items) {
    const src = byName.get(nameKey(it.name));
    if (!src) continue;
    copied++;
    if (src.familyId) await tx.scope3Item.update({ where: { id: it.id }, data: { familyId: src.familyId } });
    for (const f of src.factors) {
      data.push({
        itemId: it.id,
        amount: f.amount,
        amountFormula: f.amountFormula,
        familyFactorId: f.familyFactorId,
        ownAmount: f.ownAmount,
        kkFactorId: f.kkFactorId,
        br18FactorId: f.br18FactorId,
        bcdFactorId: f.bcdFactorId,
        customFactorId: f.customFactorId,
      });
    }
  }
  if (data.length) await tx.scope3ItemFactor.createMany({ data });
  return copied;
}

const nameKey = (s: string) => s.trim().toLowerCase();
