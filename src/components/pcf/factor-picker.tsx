"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { assignPcfFactor, searchPcfFactors, type PcfLine } from "@/lib/actions/pcf-factors";
import { addScope3FamilyFactor, addScope3ItemFactor, searchScope3Factors } from "@/lib/actions/scope3";
import { FACTOR_KIND_LABELS, formatFactor, type FactorKind, type FactorView } from "@/lib/pcf/factors";
import { cx, Input, Select } from "@/components/ui";

const KINDS: FactorKind[] = ["KLIMAKOMPASSET", "BR18", "BCD", "CUSTOM"];

/** Hvor den valgte faktor skal knyttes: en PCF-linje, en scope 3-vare eller en varekategori af varer (ESG) */
export type FactorTarget = { line: PcfLine } | { scope3ItemId: string } | { scope3FamilyId: string };

/**
 * Søg og vælg en emissionsfaktor til en PCF-linje eller en scope 3-vare. Bibliotekerne vises som faneblade og
 * søges hver for sig, så de ikke blandes sammen.
 */
export function FactorPicker({
  orgId,
  line,
  scope3ItemId,
  scope3FamilyId,
  lineLabel,
  hint,
  year,
  disabled,
}: {
  orgId: string;
  line?: PcfLine;
  scope3ItemId?: string;
  scope3FamilyId?: string;
  lineLabel: string;
  hint: { q: string; library: FactorKind };
  year: number;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (disabled) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50">
        + Faktor
      </button>
      {open && <PickerDialog orgId={orgId} target={scope3ItemId ? { scope3ItemId } : scope3FamilyId ? { scope3FamilyId } : { line: line! }} lineLabel={lineLabel} hint={hint} year={year} onClose={() => setOpen(false)} />}
    </>
  );
}

function PickerDialog({ orgId, target, lineLabel, hint, year: initialYear, onClose }: { orgId: string; target: FactorTarget; lineLabel: string; hint: { q: string; library: FactorKind }; year: number; onClose: () => void }) {
  const router = useRouter();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<FactorKind>(hint.library);
  const [q, setQ] = useState(hint.q);
  const [country, setCountry] = useState("");
  const [year, setYear] = useState(initialYear);
  const [data, setData] = useState<{ results: FactorView[]; countries: string[]; years: number[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const [pending, startTransition] = useTransition();
  const isScope3 = !("line" in target);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  // Søg med en lille forsinkelse, mens der skrives
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const search = isScope3 ? searchScope3Factors : searchPcfFactors;
        const r = await search({ orgId, kind, q, country: country || undefined, year });
        if (!cancelled) setData(r);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [orgId, kind, q, country, year, isScope3]);

  function choose(f: FactorView) {
    startTransition(async () => {
      const r =
        "scope3ItemId" in target
          ? await addScope3ItemFactor({ orgId, itemId: target.scope3ItemId, kind: f.kind, factorId: f.id })
          : "scope3FamilyId" in target
            ? await addScope3FamilyFactor({ orgId, familyId: target.scope3FamilyId, kind: f.kind, factorId: f.id })
            : await assignPcfFactor({ orgId, line: target.line, kind: f.kind, factorId: f.id });
      setMsg(r);
      if (r.ok) {
        router.refresh();
        onClose();
      }
    });
  }

  const defaultCountry = kind === "BCD" ? "DK" : "Danmark";

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-[min(56rem,calc(100vw-2rem))] rounded-xl border border-neutral-200 p-0 shadow-2xl backdrop:bg-neutral-900/40"
    >
      <div className="flex max-h-[85vh] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="font-semibold">
              Vælg emissionsfaktor
            </h2>
            <p className="mt-0.5 truncate text-sm text-neutral-600">{lineLabel}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-sm text-neutral-600 hover:bg-neutral-100">
            Luk
          </button>
        </div>

        <div className="space-y-3 border-b border-neutral-200 px-5 py-3">
          <div role="tablist" aria-label="Bibliotek" className="flex flex-wrap gap-1.5">
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={k === kind}
                onClick={() => {
                  setKind(k);
                  setCountry("");
                }}
                className={cx(
                  "rounded-full border px-3 py-1 text-sm font-medium",
                  k === kind ? "border-brand-600 bg-brand-600 text-white" : "border-neutral-200 text-neutral-700 hover:bg-neutral-50",
                )}
              >
                {FACTOR_KIND_LABELS[k]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Søg, fx el, diesel, aluminium, beton, mælk" aria-label="Søg" className="min-w-56 flex-1" autoFocus />
            {data && data.countries.length > 1 && (
              <Select value={country || defaultCountry} onChange={(e) => setCountry(e.target.value)} aria-label="Land" className="w-auto">
                {data.countries.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
            {kind === "KLIMAKOMPASSET" && data && data.years.length > 0 && (
              <Select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="År" className="w-auto">
                {data.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            )}
          </div>
          {kind === "BR18" && <p className="text-xs text-neutral-500">BR18 bruger modul A1–A3 (vugge til port) pr. deklareret enhed og bogføres som scope 3.</p>}
          {kind === "BCD" && <p className="text-xs text-neutral-500">kg CO2e pr. kg vare inkl. landbrug, iLUC, forarbejdning, emballage, transport og detail. Bogføres som scope 3. Kilde: CONCITO (CC BY 4.0).</p>}
        </div>

        <div className="min-h-48 flex-1 overflow-y-auto" aria-busy={loading}>
          {msg.error && <p className="mx-5 mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{msg.error}</p>}
          {!data ? (
            <p className="px-5 py-8 text-center text-sm text-neutral-500">Søger…</p>
          ) : data.results.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-neutral-500">
              {kind === "CUSTOM" ? "Ingen egne faktorer matcher. Opret dem under fanen Egne faktorer." : "Ingen faktorer matcher søgningen."}
            </p>
          ) : (
            <ul className={cx("divide-y divide-neutral-100", loading && "opacity-60")}>
              {data.results.map((f) => (
                <li key={f.id} className="flex items-center gap-3 px-5 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{f.title}</p>
                    <p className="truncate text-xs text-neutral-500">
                      {f.subtitle}
                      {f.country ? ` · ${f.country}` : ""}
                      {f.ref ? ` · ${f.ref}` : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right text-xs tabular-nums text-neutral-700">
                    <p className="font-medium">
                      {formatFactor(f.total)} kg CO2e/{f.unit}
                    </p>
                    <p className="text-neutral-500">
                      S1 {formatFactor(f.scope1)} · S2 {formatFactor(f.scope2)} · S3 {formatFactor(f.scope3)}
                    </p>
                  </div>
                  <button type="button" disabled={pending} onClick={() => choose(f)} className="shrink-0 rounded-md border border-brand-600 px-3 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-50">
                    Vælg
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
}
