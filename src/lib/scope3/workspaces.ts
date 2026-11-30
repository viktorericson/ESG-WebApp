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
