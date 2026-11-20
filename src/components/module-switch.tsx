"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { MODULE_DESCRIPTIONS, MODULE_LABELS, moduleFromPath, moduleHome, type AppModule } from "@/lib/modules";
import { cx } from "./ui";

const brand = "text-sm font-semibold uppercase tracking-wider text-brand-600";

/** Modulnavnet i toppen. Har koncernen både ESG og PCF, åbner et klik en menu, hvor man skifter modul. */
export function ModuleSwitch({ orgId, modules }: { orgId: string; modules: AppModule[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = modules.length === 1 ? modules[0] : moduleFromPath(pathname, orgId);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  if (modules.length < 2) {
    return (
      <Link href={moduleHome(orgId, current ?? "esg")} className={brand}>
        {MODULE_LABELS[current ?? "esg"]}
      </Link>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} className={cx(brand, "-mx-1.5 flex items-center gap-1 rounded-md px-1.5 py-0.5 hover:bg-brand-50")}>
        {MODULE_LABELS[current]}
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden className={cx("size-4 transition-transform", open && "rotate-180")}>
          <path fillRule="evenodd" d="M5.2 7.2a.75.75 0 0 1 1.06.02L10 11.1l3.74-3.88a.75.75 0 1 1 1.08 1.04l-4.28 4.44a.75.75 0 0 1-1.08 0L5.18 8.26a.75.75 0 0 1 .02-1.06Z" clipRule="evenodd" />
        </svg>
      </button>
      {open && (
        <div role="menu" className="absolute left-0 top-full z-20 mt-1 w-64 overflow-hidden rounded-lg border border-neutral-200 bg-white py-1 shadow-lg">
          {modules.map((m) => (
            <Link
              key={m}
              href={moduleHome(orgId, m)}
              role="menuitem"
              onClick={() => setOpen(false)}
              aria-current={m === current ? "page" : undefined}
              className={cx("flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-neutral-50", m === current && "bg-brand-50/60")}
            >
              <span>
                <span className="block font-semibold text-neutral-900">{MODULE_LABELS[m]}</span>
                <span className="block text-xs text-neutral-500">{MODULE_DESCRIPTIONS[m]}</span>
              </span>
              {m === current && (
                <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden className="size-4 text-brand-600">
                  <path fillRule="evenodd" d="M16.7 5.3a1 1 0 0 1 0 1.4l-8 8a1 1 0 0 1-1.4 0l-4-4a1 1 0 1 1 1.4-1.4L8 12.58l7.3-7.3a1 1 0 0 1 1.4 0Z" clipRule="evenodd" />
                </svg>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
