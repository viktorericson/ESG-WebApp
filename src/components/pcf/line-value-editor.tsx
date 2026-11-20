"use client";

import { useState } from "react";
import { ActionForm, FieldError, SubmitButton } from "@/components/action-form";
import { cx, Input, Select } from "@/components/ui";
import { savePcfLineValue } from "@/lib/actions/pcf-reporting";

type Method = "DIRECT" | "PERCENT" | "KEY";

const fmt = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 6 });
/** Til inputfelter: uden tusindtalspunktum, så "17.772" ikke læses som 17,772, når der gemmes igen */
const plainFmt = new Intl.NumberFormat("da-DK", { maximumFractionDigits: 6, useGrouping: false });
const show = (n: number | null | undefined) => (n === null || n === undefined ? "" : plainFmt.format(n));

export const METHOD_LABELS: Record<Method, string> = { DIRECT: "Mængde", PERCENT: "Procent af total", KEY: "Fordelingsnøgle" };

/** Mængde og fordeling for én faktor på én linje (Qlik: Enter quantity / Report allocation line quantity) */
export function LineValueEditor({
  orgId,
  flowId,
  lineKey,
  assignmentId,
  unit,
  value,
  keys,
  esg,
  esgUnavailable,
  disabled,
}: {
  orgId: string;
  flowId: string;
  lineKey: string;
  assignmentId: string;
  unit: string;
  value: { method: Method; quantity: number | null; total: number | null; percent: number | null; keyId: string | null; totalFromEsg: boolean; note: string | null } | undefined;
  keys: { id: string; name: string; share: number }[];
  esg: { value: number; label: string } | null;
  esgUnavailable: string | null;
  disabled: boolean;
}) {
  const [method, setMethod] = useState<Method>(value?.method ?? "DIRECT");
  const [fromEsg, setFromEsg] = useState(value?.totalFromEsg ?? false);

  return (
    <ActionForm action={savePcfLineValue} className="space-y-2">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="flowId" value={flowId} />
      <input type="hidden" name="lineKey" value={lineKey} />
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <fieldset disabled={disabled} className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-neutral-600">
          Fordeling
          <Select name="method" value={method} onChange={(e) => setMethod(e.target.value as Method)} className="mt-0.5 w-auto py-1.5">
            {(Object.keys(METHOD_LABELS) as Method[]).map((m) => (
              <option key={m} value={m} disabled={m === "KEY" && keys.length === 0}>
                {METHOD_LABELS[m]}
                {m === "KEY" && keys.length === 0 ? " (opret en nøgle først)" : ""}
              </option>
            ))}
          </Select>
        </label>

        {method === "DIRECT" ? (
          <label className="text-xs text-neutral-600">
            Mængde ({unit})
            <Input name="quantity" inputMode="decimal" defaultValue={show(value?.quantity)} className="mt-0.5 w-36 py-1.5 text-right tabular-nums" />
            <FieldError name="quantity" />
          </label>
        ) : (
          <>
            <label className="text-xs text-neutral-600">
              Total ({unit})
              {fromEsg ? (
                <span className="mt-0.5 block w-36 rounded-md border border-brand-200 bg-brand-50 px-3 py-1.5 text-right text-sm tabular-nums text-brand-800">{esg ? fmt.format(esg.value) : "–"}</span>
              ) : (
                <Input name="total" inputMode="decimal" defaultValue={show(value?.totalFromEsg ? null : value?.total)} className="mt-0.5 w-36 py-1.5 text-right tabular-nums" />
              )}
              <FieldError name="total" />
            </label>
            {method === "PERCENT" ? (
              <label className="text-xs text-neutral-600">
                Andel (%)
                <Input name="percent" inputMode="decimal" defaultValue={show(value?.percent)} className="mt-0.5 w-24 py-1.5 text-right tabular-nums" />
                <FieldError name="percent" />
              </label>
            ) : (
              <label className="text-xs text-neutral-600">
                Nøgle
                <Select name="keyId" defaultValue={value?.keyId ?? keys[0]?.id ?? ""} className="mt-0.5 w-auto py-1.5">
                  {keys.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name} ({fmt.format(k.share * 100)} %)
                    </option>
                  ))}
                </Select>
                <FieldError name="keyId" />
              </label>
            )}
          </>
        )}
        <SubmitButton variant="secondary" pendingText="…" className="py-1.5">
          Gem
        </SubmitButton>
      </fieldset>
      {method !== "DIRECT" && (esg || esgUnavailable) && (
        <label className={cx("flex items-center gap-2 text-xs", esg ? "text-neutral-700" : "text-neutral-400")}>
          <input type="checkbox" name="totalFromEsg" checked={fromEsg && !!esg} disabled={disabled || !esg} onChange={(e) => setFromEsg(e.target.checked)} className="size-3.5 accent-brand-600" />
          {esg ? `Brug ESG-data – ${esg.label.replace(" (ESG)", "").toLowerCase()}: ${fmt.format(esg.value)} ${unit}` : `ESG-data kan ikke bruges: ${esgUnavailable}`}
        </label>
      )}
      <Input name="note" defaultValue={value?.note ?? ""} placeholder="Note, fx hvordan mængden er fundet" aria-label="Note" disabled={disabled} className="py-1.5 text-xs" />
    </ActionForm>
  );
}
