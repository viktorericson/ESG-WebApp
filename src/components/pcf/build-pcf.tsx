"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { updatePcfFlowLine } from "@/lib/actions/pcf-flow";
import { cx } from "@/components/ui";

/** "Medtag"-afkrydsning for en PCF-linje (Qlik: Build PCF → Include) */
export function IncludeToggle({ orgId, flowId, lineKey, include, disabled, label }: { orgId: string; flowId: string; lineKey: string; include: boolean; disabled?: boolean; label: string }) {
  const router = useRouter();
  const [value, setValue] = useState(include);
  const [pending, start] = useTransition();
  return (
    <input
      type="checkbox"
      checked={value}
      disabled={disabled || pending}
      aria-label={`Medtag ${label}`}
      onChange={(e) => {
        const next = e.target.checked;
        setValue(next);
        start(async () => {
          const r = await updatePcfFlowLine({ orgId, flowId, key: lineKey, include: next });
          if (r.error) setValue(!next);
          router.refresh();
        });
      }}
      className="size-4 accent-brand-600"
    />
  );
}

/** Note til en PCF-linje. Gemmes, når feltet forlades. */
export function LineNote({ orgId, flowId, lineKey, note, disabled }: { orgId: string; flowId: string; lineKey: string; note: string; disabled?: boolean }) {
  const [value, setValue] = useState(note);
  const [saved, setSaved] = useState(note);
  const [state, setState] = useState<"idle" | "saving" | "error">("idle");
  return (
    <input
      type="text"
      value={value}
      disabled={disabled}
      placeholder={disabled ? "" : "Note"}
      aria-label="Note"
      onChange={(e) => setValue(e.target.value)}
      onBlur={async () => {
        if (value === saved) return;
        setState("saving");
        const r = await updatePcfFlowLine({ orgId, flowId, key: lineKey, note: value });
        if (r.error) setState("error");
        else {
          setSaved(value);
          setState("idle");
        }
      }}
      className={cx(
        "w-full rounded-md border bg-transparent px-2 py-1 text-sm focus:border-brand-500 focus:bg-white focus:outline-none",
        state === "error" ? "border-red-400" : "border-transparent hover:border-neutral-200",
        state === "saving" && "opacity-60",
      )}
    />
  );
}
