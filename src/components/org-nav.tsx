"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { moduleFromPath, type AppModule } from "@/lib/modules";
import { cx } from "./ui";

type Item = { href: string; label: string; exact?: boolean; also?: string[] };

export function OrgNav({
  orgId,
  modules,
  isAdmin,
  showMembers,
  showReports,
}: {
  orgId: string;
  modules: AppModule[];
  isAdmin: boolean;
  showMembers: boolean;
  showReports: boolean;
}) {
  const pathname = usePathname();
  const base = `/org/${orgId}`;
  const current = modules.length === 1 ? modules[0] : moduleFromPath(pathname, orgId);

  const moduleItems: Item[] =
    current === "pcf"
      ? [
          { href: `${base}/pcf`, label: "Overblik", exact: true },
          { href: `${base}/pcf/masterdata`, label: "Stamdata" },
          { href: `${base}/pcf/factors`, label: "CO2-faktorer" },
          { href: `${base}/pcf/products`, label: "Produkter" },
          { href: `${base}/pcf/reporting`, label: "Rapportering" },
        ]
      : [
          { href: base, label: "Overblik", exact: true, also: [`${base}/companies`] },
          ...(showReports ? [{ href: `${base}/reports`, label: "Rapporter" }] : []),
        ];
  const items: Item[] = [
    ...moduleItems,
    ...(showMembers ? [{ href: `${base}/members`, label: "Medlemmer" }] : []),
    ...(isAdmin ? [{ href: `${base}/settings`, label: "Indstillinger" }] : []),
  ];

  return (
    <nav aria-label="Koncern" className="-mb-px flex overflow-x-auto [mask-image:linear-gradient(to_right,black_85%,transparent)] [scrollbar-width:none] sm:gap-1 sm:[mask-image:none]">
      {items.map((item) => {
        const active = item.exact ? pathname === item.href || (item.also ?? []).some((p) => pathname.startsWith(p)) : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "whitespace-nowrap border-b-2 px-2.5 py-2.5 text-sm font-medium sm:px-3",
              active ? "border-brand-600 text-brand-700" : "border-transparent text-neutral-600 hover:text-neutral-900",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
