import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { deny, requireOrgAccess } from "@/lib/auth";
import { fallbackHome } from "@/lib/modules";
import type { Access } from "@/lib/permissions";

/** Kan se PCF: koncernadmin, læser og selskabsansvarlige (for deres egne selskaber) */
export const canUsePcf = (access: Access) => access.canViewAll || access.managesAnyCompany;

/**
 * Adgang til PCF i koncernen. Er PCF slået fra, sendes brugeren til ESG. Lokationsbidragydere har
 * ikke adgang til PCF (vises som 404).
 */
export const requirePcfAccess = cache(async (orgId: string) => {
  const ctx = await requireOrgAccess(orgId);
  if (!ctx.organization.pcfEnabled) redirect(fallbackHome(orgId, ctx.organization, "pcf"));
  if (!canUsePcf(ctx.access)) deny();
  return ctx;
});
