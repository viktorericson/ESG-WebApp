"use server";

import { requireOrgAccess } from "@/lib/auth";
import { db } from "@/lib/db";
import { loadModuleScope, type ModuleCommentInfo, type Target } from "@/lib/module-data";

type Input = { orgId: string; periodId: string; moduleKey: string; target: Target; sectionKey: string };

export type CommentResult = { ok: true; comment: ModuleCommentInfo } | { ok: false; error: string };

const MAX_LENGTH = 4000;

/** Tilføjer en intern kommentar til en sektion. Kommentarer indgår ikke i rapporten. */
export async function addModuleComment(input: Input & { body: string }): Promise<CommentResult> {
  const { user, access } = await requireOrgAccess(input.orgId);
  const scope = await loadModuleScope(input.orgId, access, input.periodId, input.moduleKey, input.target);
  if (!scope) return { ok: false, error: "Modulet findes ikke, eller du har ikke adgang." };
  if (!scope.canComment) return { ok: false, error: "Du har ikke adgang til at kommentere dette modul." };
  if (!scope.def.sections.some((s) => s.key === input.sectionKey)) return { ok: false, error: "Sektionen findes ikke." };

  const body = input.body?.trim().slice(0, MAX_LENGTH);
  if (!body) return { ok: false, error: "Skriv en kommentar." };

  const row = await db.moduleComment.create({
    data: {
      periodId: scope.period.id,
      moduleKey: input.moduleKey,
      targetKey: scope.targetKey,
      sectionKey: input.sectionKey,
      companyId: scope.company.id,
      locationId: scope.location?.id ?? null,
      body,
      authorId: user.id,
    },
  });
  return {
    ok: true,
    comment: {
      id: row.id,
      sectionKey: row.sectionKey,
      body: row.body,
      year: scope.period.year,
      periodId: row.periodId,
      author: user.name ?? user.email,
      authorId: user.id,
      createdAt: row.createdAt.toISOString(),
    },
  };
}

/** Sletter en kommentar. Forfatteren kan slette sine egne; koncernadmin kan slette alle. */
export async function deleteModuleComment(input: { orgId: string; commentId: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const { user, access } = await requireOrgAccess(input.orgId);
  const row = await db.moduleComment.findFirst({ where: { id: input.commentId, company: { organizationId: input.orgId } } });
  if (!row) return { ok: false, error: "Kommentaren findes ikke." };
  const scope = await loadModuleScope(input.orgId, access, row.periodId, row.moduleKey, { companyId: row.companyId, locationId: row.locationId });
  if (!scope?.canComment || (row.authorId !== user.id && !access.isAdmin)) return { ok: false, error: "Du kan kun slette dine egne kommentarer." };
  await db.moduleComment.delete({ where: { id: row.id } });
  return { ok: true };
}
