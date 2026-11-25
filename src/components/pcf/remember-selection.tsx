"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { PCF_COMPANY_COOKIE, PCF_YEAR_COOKIE } from "@/lib/pcf/selection-cookies";

/** Husker år og selskab fra URL'en, så de følger med til de andre PCF-faner (læses af pcfSelection) */
export function RememberPcfSelection({ orgId }: { orgId: string }) {
  const sp = useSearchParams();
  const year = sp.get("year");
  const company = sp.get("company");
  useEffect(() => {
    const set = (name: string, value: string) =>
      (document.cookie = `${name}=${encodeURIComponent(value)}; path=/org/${orgId}/pcf; max-age=${60 * 60 * 24 * 180}; samesite=lax`);
    if (year && /^\d{4}$/.test(year)) set(PCF_YEAR_COOKIE, year);
    if (company) set(PCF_COMPANY_COOKIE, company);
  }, [orgId, year, company]);
  return null;
}
