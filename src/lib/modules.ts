/**
 * Moduler i appen. Platform-admin slår ESG og/eller PCF til pr. koncern; licensen er fælles.
 * Rene funktioner (ingen I/O), så de kan enhedstestes.
 */

export type AppModule = "esg" | "pcf";

export type ModuleFlags = { esgEnabled: boolean; pcfEnabled: boolean };

export const MODULE_LABELS: Record<AppModule, string> = {
  esg: "ESG",
  pcf: "PCF",
};

export const MODULE_DESCRIPTIONS: Record<AppModule, string> = {
  esg: "ESG-rapportering (VSME)",
  pcf: "Produkt-klimaaftryk (PCF)",
};

export function enabledModules(org: ModuleFlags): AppModule[] {
  return [...(org.esgEnabled ? (["esg"] as const) : []), ...(org.pcfEnabled ? (["pcf"] as const) : [])];
}

/** Forsiden for et modul i koncernen */
export function moduleHome(orgId: string, module: AppModule) {
  return module === "pcf" ? `/org/${orgId}/pcf` : `/org/${orgId}`;
}

/** Hvor brugeren skal hen, når et modul er slået fra: det andet modul, ellers indstillinger */
export function fallbackHome(orgId: string, org: ModuleFlags, disabled: AppModule) {
  const other = enabledModules(org).find((m) => m !== disabled);
  return other ? moduleHome(orgId, other) : `/org/${orgId}/settings`;
}

/** Aktivt modul ud fra stien */
export function moduleFromPath(pathname: string, orgId: string): AppModule {
  return pathname.startsWith(`/org/${orgId}/pcf`) ? "pcf" : "esg";
}
