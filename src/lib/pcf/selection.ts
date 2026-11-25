import { cookies } from "next/headers";
import { PCF_COMPANY_COOKIE, PCF_YEAR_COOKIE } from "@/lib/pcf/selection-cookies";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

/**
 * Valgt år og selskab i PCF. URL'en vinder; ellers bruges det sidst valgte (cookie sat af RememberPcfSelection),
 * så året følger med, når man skifter mellem Produkter, Rapportering osv.
 */
export async function pcfSelection(sp: Record<string, string | string[] | undefined>) {
  const jar = await cookies();
  const n = Number(first(sp.year) ?? jar.get(PCF_YEAR_COOKIE)?.value);
  const year = Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : new Date().getFullYear();
  const companyId = first(sp.company) ?? jar.get(PCF_COMPANY_COOKIE)?.value;
  return { year, companyId };
}
