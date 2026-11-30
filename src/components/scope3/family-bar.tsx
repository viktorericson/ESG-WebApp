"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { assignScope3Family } from "@/lib/actions/scope3";
import { Button, Input, Select } from "@/components/ui";
import type { ActionState } from "@/lib/validation";

/** Formularen, varernes afkrydsningsfelter hører til (via form-attributten) */
export const FAMILY_FORM_ID = "scope3-family-assign";

/** Skjult, indtil "Lav varekategorier" er slået til (data-scope3-picking på <html>) */
const PICK_CLASS = "hidden size-4 shrink-0 accent-brand-600 [:root[data-scope3-picking]_&]:block";

const allBoxes = () => Array.from(document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${FAMILY_FORM_ID}"][name=itemIds]`));
/** Varer skjult af søgefilteret markeres ikke af "Markér alle" */
const boxes = () => allBoxes().filter((b) => !b.closest("[data-scope3-item]")?.hasAttribute("hidden"));

const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * Viser kun varer, hvis navn (eller varekategoriens navn) indeholder alle søgeordene. Varekategorier uden
 * træf skjules, og dem med træf foldes ud. Returnerer antal viste og antal varer i alt.
 */
function applyFilter(q: string) {
  const w = words(q);
  let shown = 0;
  let total = 0;
  for (const section of document.querySelectorAll<HTMLElement>("[data-scope3-family]")) {
    const fam = (section.dataset.scope3Family ?? "").toLowerCase();
    let hits = 0;
    for (const li of section.querySelectorAll<HTMLElement>("[data-scope3-item]")) {
      const text = `${fam} ${(li.dataset.scope3Item ?? "").toLowerCase()}`;
      const match = w.every((x) => text.includes(x));
      li.hidden = !match;
      total++;
      if (match) hits++;
    }
    shown += hits;
    const famMatch = fam !== "" && w.length > 0 && w.every((x) => fam.includes(x));
    section.hidden = w.length > 0 && hits === 0 && !famMatch;
    if (w.length > 0 && hits > 0) section.querySelector("details")?.setAttribute("open", "");
  }
  // Workspaces uden træf skjules; dem med træf foldes ud
  for (const ws of document.querySelectorAll<HTMLDetailsElement>("[data-scope3-workspace]")) {
    const hits = Array.from(ws.querySelectorAll<HTMLElement>("[data-scope3-family]")).some((s) => !s.hidden && s.querySelector("[data-scope3-item]:not([hidden])"));
    ws.hidden = w.length > 0 && !hits;
    if (w.length > 0 && hits) ws.open = true;
  }
  return { shown, total };
}

/** Afkrydsningsfelt ud for en vare */
export function ItemCheckbox({ id, name }: { id: string; name: string }) {
  return <input type="checkbox" form={FAMILY_FORM_ID} name="itemIds" value={id} aria-label={`Markér ${name}`} className={PICK_CLASS} />;
}

/** Afkrydsningsfelt, der markerer alle varer i en varekategori (eller alle uden varekategori) */
export function SectionCheckbox({ itemIds, label }: { itemIds: string[]; label: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      title={label}
      className={PICK_CLASS}
      onChange={(e) => {
        const ids = new Set(itemIds);
        for (const b of boxes()) if (ids.has(b.value)) b.checked = e.target.checked;
        document.dispatchEvent(new Event("scope3-selection"));
      }}
    />
  );
}

/**
 * Værktøjslinjen over varerne: markér varer og flyt dem til en varekategori (fx "Chips"), så de får
 * varekategoriens emissionsfaktorer.
 */
export function FamilyBar({ orgId, supplierId, families }: { orgId: string; supplierId: string; families: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(assignScope3Family, {});
  const [count, setCount] = useState(0);
  const [target, setTarget] = useState(families.length ? families[0].id : "new");
  const all = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [picking, setPicking] = useState(false);

  // Afkrydsningsfelterne ved varerne vises kun, mens der laves varekategorier (styres med CSS, se PICK_CLASS)
  useEffect(() => {
    const root = document.documentElement;
    if (picking) root.dataset.scope3Picking = "";
    else delete root.dataset.scope3Picking;
    return () => {
      delete root.dataset.scope3Picking;
    };
  }, [picking]);
  const [found, setFound] = useState<{ shown: number; total: number } | null>(null);

  // Filteret gælder også rækker, der tegnes igen efter en gemning
  useEffect(() => {
    applyFilter(query);
  });

  function search(q: string) {
    setQuery(q);
    const r = applyFilter(q);
    setFound(words(q).length ? r : null);
    document.dispatchEvent(new Event("scope3-selection"));
  }

  useEffect(() => {
    const update = () => {
      // Markeringen bevares på tværs af søgninger; "Markér alle" afspejler de viste varer
      setCount(allBoxes().filter((x) => x.checked).length);
      const b = boxes();
      const n = b.filter((x) => x.checked).length;
      if (all.current) {
        all.current.checked = n > 0 && n === b.length;
        all.current.indeterminate = n > 0 && n < b.length;
      }
    };
    const onChange = (e: Event) => {
      const t = e.target as HTMLInputElement | null;
      if (t?.getAttribute?.("form") === FAMILY_FORM_ID) update();
    };
    document.addEventListener("change", onChange);
    document.addEventListener("scope3-selection", update);
    update();
    return () => {
      document.removeEventListener("change", onChange);
      document.removeEventListener("scope3-selection", update);
    };
  }, []);

  // Efter en flytning starter markeringen forfra
  useEffect(() => {
    if (!state.ok) return;
    for (const b of allBoxes()) b.checked = false;
    document.dispatchEvent(new Event("scope3-selection"));
  }, [state]);

  // En valgt varekategori, der er slettet i mellemtiden, falder tilbage til den første
  const selected = target === "new" || target === "" || families.some((f) => f.id === target) ? target : (families[0]?.id ?? "new");

  function togglePicking() {
    if (picking) {
      for (const b of allBoxes()) b.checked = false;
      document.dispatchEvent(new Event("scope3-selection"));
    }
    setPicking((p) => !p);
  }

  return (
    <div className="border-b border-neutral-200">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
        <Input
          type="search"
          value={query}
          onChange={(e) => search(e.target.value)}
          placeholder="Søg i varer, fx bolsjer 80g"
          aria-label="Søg i varer"
          className="min-w-48 flex-1 py-1.5"
        />
        {found && (
          <span className="text-xs text-neutral-600">
            {found.shown} af {found.total} varer
          </span>
        )}
        <Button type="button" variant={picking ? "primary" : "secondary"} className="py-1.5" onClick={togglePicking} aria-expanded={picking}>
          {picking ? "Færdig" : "Lav varekategorier"}
        </Button>
      </div>

      <form id={FAMILY_FORM_ID} action={action} hidden={!picking} className="space-y-2 border-t border-brand-100 bg-brand-50/50 px-5 py-3">
        <input type="hidden" name="orgId" value={orgId} />
        <input type="hidden" name="supplierId" value={supplierId} />
        <p className="text-sm text-neutral-700">Markér varerne ved navnet, og flyt dem til en varekategori. Varerne får kategoriens emissionsfaktorer, men kan stadig have hver sin mængde.</p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <input
              ref={all}
              type="checkbox"
              className="size-4 accent-brand-600"
              onChange={(e) => {
                for (const b of boxes()) b.checked = e.target.checked;
                document.dispatchEvent(new Event("scope3-selection"));
              }}
            />
            <span className="text-neutral-700">{count ? `${count} markeret` : found ? "Markér alle viste" : "Markér alle"}</span>
          </label>
          <span className="text-neutral-300" aria-hidden="true">
            |
          </span>
          <span className="text-neutral-600">Flyt til</span>
          <Select name="familyId" value={selected} onChange={(e) => setTarget(e.target.value)} aria-label="Varekategori" className="w-auto py-1.5">
            {families.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
            <option value="new">Ny varekategori…</option>
            <option value="">Ingen varekategori</option>
          </Select>
          {selected === "new" && <Input name="newName" placeholder="fx Chips" aria-label="Navn på ny varekategori" maxLength={120} className="w-40 py-1.5" />}
          <Button type="submit" className="py-1.5" disabled={pending || count === 0}>
            {pending ? "Flytter…" : "Flyt markerede"}
          </Button>
        </div>
        {state.error && <p className="text-sm text-red-700">{state.error}</p>}
        {state.fieldErrors?.newName && <p className="text-sm text-red-700">{state.fieldErrors.newName}</p>}
        {state.ok && <p className="text-sm text-green-700">{state.ok}</p>}
      </form>
    </div>
  );
}
