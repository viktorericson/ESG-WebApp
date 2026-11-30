"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { columnLabels, firstDataRow, guessMapping, planImport, workspaceNameFromFile, WORKSPACE_NAME_MAX, type Cell, type DuplicateMode, type ImportMapping } from "@/lib/scope3/item-import";
import { Badge, Button, Input, Label, Select } from "@/components/ui";

const num = (n: number) => new Intl.NumberFormat("da-DK", { maximumFractionDigits: 6 }).format(n);
const PREVIEW_LINES = 50;
const rowPreview = (r: Cell[]) => {
  const t = r.filter((c) => c !== null && c !== "").map(String).join(" · ");
  return t.length > 70 ? `${t.slice(0, 70)}…` : t;
};
const n = (count: number, one: string, many: string) => `${count.toLocaleString("da-DK")} ${count === 1 ? one : many}`;

type Props = {
  orgId: string;
  supplierId: string;
  periodId: string;
  year: number;
  /** Leverandørens workspaces med deres varer (varer genkendes kun inden for det valgte workspace) */
  workspaces: { id: string; name: string; items: { id: string; name: string }[] }[];
  groups: { name: string }[];
  /** Varenavne (små bogstaver) hos leverandøren, der har faktorer → workspacet, faktorerne kopieres fra */
  factorSources: Record<string, string>;
};

/**
 * Import af varer fra et regneark: vælg fil → vælg kolonner → se, hvad der sker → importér.
 * Forhåndsvisningen bruger samme planImport som serveren.
 */
export function Scope3ItemImport({ orgId, supplierId, periodId, year, workspaces, groups, factorSources }: Props) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; rows: Cell[][] } | null>(null);
  const [mapping, setMapping] = useState<ImportMapping | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [workspaceId, setWorkspaceId] = useState("new");
  const [newName, setNewName] = useState("");
  const [duplicates, setDuplicates] = useState<DuplicateMode>("add");

  // Et valgt workspace, der er slettet i mellemtiden, falder tilbage til et nyt
  const target = workspaces.find((w) => w.id === workspaceId);
  const items = target?.items;
  const plan = useMemo(() => (file && mapping ? planImport(file.rows, mapping, items ?? [], groups) : null), [file, mapping, items, groups]);
  const labels = useMemo(() => (file && mapping ? columnLabels(file.rows, mapping.headerRow) : []), [file, mapping]);

  function reset() {
    setFile(null);
    setMapping(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function read(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    setError(null);
    setOk(null);
    const fd = new FormData();
    fd.append("orgId", orgId);
    fd.append("supplierId", supplierId);
    fd.append("file", f);
    const res = await fetch("/api/scope3/item-import/parse", { method: "POST", body: fd });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(json.error ?? "Filen kunne ikke læses");
      if (fileRef.current) fileRef.current.value = "";
      return;
    }
    setFile({ name: f.name, rows: json.rows });
    setMapping(guessMapping(json.rows));
    // Hver ny fil starter som et nyt workspace med filens navn
    setWorkspaceId("new");
    setNewName(workspaceNameFromFile(f.name));
  }

  async function submit() {
    if (!file || !mapping) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/scope3/item-import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId, supplierId, periodId, rows: file.rows, mapping, workspaceId: target ? target.id : "new", newWorkspace: newName, duplicates }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(json.error ?? "Importen fejlede");
      return;
    }
    setOk(json.ok);
    reset();
    router.refresh();
  }

  const set = (patch: Partial<ImportMapping>) => setMapping((m) => (m ? { ...m, ...patch } : m));
  if (!file || !mapping || !plan) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-neutral-600">
          Upload et regneark (.xlsx eller .csv) med én vare pr. række. Du vælger bagefter, hvilke kolonner der er varenavn, enhed, mængde og varegruppe, og ser, hvad der bliver
          oprettet, før noget gemmes. Mængderne gælder for {year}.
        </p>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={busy}
          onChange={(e) => read(e.target.files?.[0])}
          className="block text-sm file:mr-3 file:rounded-md file:border file:border-neutral-300 file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-medium hover:file:bg-neutral-50"
        />
        {busy && <p className="text-sm text-neutral-500">Læser filen…</p>}
        {error && <p className="text-sm text-red-700">{error}</p>}
        {ok && <p className="text-sm text-green-700">{ok}</p>}
      </div>
    );
  }

  const fresh = plan.lines.filter((l) => !l.existingId).length;
  const sourceOf = (l: (typeof plan.lines)[number]) => (l.existingId ? undefined : factorSources[l.name.trim().toLowerCase()]);
  const withFactors = plan.lines.filter((l) => sourceOf(l) !== undefined).length;
  const updated = plan.lines.length - fresh;
  const dataRows = file.rows.length - firstDataRow(mapping);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p>
          <span className="font-medium">{file.name}</span> · {dataRows.toLocaleString("da-DK")} rækker
        </p>
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={reset} disabled={busy}>
          Vælg en anden fil
        </Button>
      </div>

      <div>
        <Label htmlFor="imp-header">Overskrifter</Label>
        <Select id="imp-header" value={mapping.headerRow === null ? "" : String(mapping.headerRow)} onChange={(e) => set({ headerRow: e.target.value === "" ? null : Number(e.target.value) })} className="mt-1">
          <option value="">Ingen overskrifter – alle rækker er varer</option>
          {file.rows.slice(0, 20).map((r, i) => (
            <option key={i} value={i}>
              Række {i + 1}: {rowPreview(r)}
            </option>
          ))}
        </Select>
        {mapping.headerRow !== null && mapping.headerRow > 0 && <p className="mt-1 text-xs text-neutral-500">Rækkerne over overskrifterne springes over.</p>}
      </div>

      <div className="space-y-3 rounded-md border border-brand-100 bg-brand-50/40 p-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="imp-ws">Importér til</Label>
            <Select id="imp-ws" value={target ? target.id : "new"} onChange={(e) => setWorkspaceId(e.target.value)} className="mt-1">
              <option value="new">Nyt workspace</option>
              {workspaces.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({n(w.items.length, "vare", "varer")})
                </option>
              ))}
            </Select>
          </div>
          {!target && (
            <div>
              <Label htmlFor="imp-ws-name">Navn på workspace</Label>
              <Input id="imp-ws-name" value={newName} maxLength={WORKSPACE_NAME_MAX} onChange={(e) => setNewName(e.target.value)} className="mt-1" placeholder="fx Vinhandel Bagsværd 2025" />
            </div>
          )}
        </div>
        {target && (
          <fieldset>
            <legend className="text-sm font-medium text-neutral-800">Varer, der allerede findes i {target.name}</legend>
            <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {(
                [
                  ["add", `Læg antal til den eksisterende mængde for ${year}`],
                  ["replace", `Overskriv mængden for ${year}`],
                ] as const
              ).map(([v, label]) => (
                <label key={v} className="flex items-center gap-2">
                  <input type="radio" name="imp-duplicates" value={v} checked={duplicates === v} onChange={() => setDuplicates(v)} className="accent-brand-600" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <ColumnSelect labels={labels} id="imp-name" label="Varenavn" value={mapping.name} onChange={(v) => set({ name: v ?? 0 })} />
        <ColumnSelect labels={labels} id="imp-qty" label={`Mængde ${year}`} value={mapping.quantity} onChange={(v) => set({ quantity: v })} optional="– ingen mængde –" />
        <ColumnSelect labels={labels} id="imp-unit" label="Enhed" value={mapping.unit} onChange={(v) => set({ unit: v })} optional="– samme enhed for alle –" />
        <div>
          <Label htmlFor="imp-unit-default">{mapping.unit === null ? "Enhed for alle varer" : "Enhed, når cellen er tom"}</Label>
          <Input id="imp-unit-default" value={mapping.unitDefault} maxLength={30} onChange={(e) => set({ unitDefault: e.target.value })} className="mt-1" placeholder="fx stk, kg eller kr." />
        </div>
        <ColumnSelect labels={labels} id="imp-group" label="Varegruppe" value={mapping.group} onChange={(v) => set({ group: v })} optional="– ingen gruppe –" />
      </div>

      <div className="rounded-md border border-neutral-200">
        <div className="flex flex-wrap items-center gap-2 border-b border-neutral-200 bg-neutral-50 px-3 py-2 text-sm">
          <Badge tone="green">{n(fresh, "ny vare", "nye varer")}</Badge>
          {updated > 0 && <Badge>{n(updated, duplicates === "add" ? "lægges til" : "overskrives", duplicates === "add" ? "lægges til" : "overskrives")}</Badge>}
          {withFactors > 0 && <Badge tone="green">{n(withFactors, "får faktorer automatisk", "får faktorer automatisk")}</Badge>}
          {plan.skipped.length > 0 && <Badge tone="amber">{n(plan.skipped.length, "række springes over", "rækker springes over")}</Badge>}
          {plan.newGroups.length > 0 && <Badge tone="amber">{n(plan.newGroups.length, "ny varegruppe", "nye varegrupper")}</Badge>}
        </div>
        {plan.lines.length === 0 ? (
          <p className="px-3 py-3 text-sm text-neutral-500">Ingen varer at importere med de valgte kolonner.</p>
        ) : (
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white text-left text-xs text-neutral-500">
                <tr>
                  <th className="px-3 py-1.5 font-medium">Vare</th>
                  <th className="px-3 py-1.5 font-medium">Enhed</th>
                  <th className="px-3 py-1.5 text-right font-medium">Mængde {year}</th>
                  <th className="px-3 py-1.5 font-medium">Varegruppe</th>
                  <th className="px-3 py-1.5 font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {plan.lines.slice(0, PREVIEW_LINES).map((l) => (
                  <tr key={l.name.toLowerCase()}>
                    <td className="px-3 py-1.5">
                      {l.name}
                      {l.rows > 1 && <span className="ml-1 text-xs text-neutral-500">({l.rows} rækker lagt sammen)</span>}
                    </td>
                    <td className="px-3 py-1.5">{l.unit}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{l.quantity === null ? "–" : num(l.quantity)}</td>
                    <td className="px-3 py-1.5">{l.group ?? "–"}</td>
                    <td className="px-3 py-1.5 text-xs text-neutral-500">{l.existingId ? (duplicates === "add" ? "Lægges til" : "Overskrives") : sourceOf(l) !== undefined ? `Ny · faktorer fra ${sourceOf(l)}` : "Ny"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {plan.lines.length > PREVIEW_LINES && <p className="px-3 py-2 text-xs text-neutral-500">… og {plan.lines.length - PREVIEW_LINES} varer mere.</p>}
          </div>
        )}
      </div>

      {plan.newGroups.length > 0 && (
        <p className="text-xs text-neutral-600">
          Nye varegrupper oprettes i kategori 1 (indkøbte varer og ydelser) og kan rettes på oversigten bagefter: {plan.newGroups.join(", ")}.
        </p>
      )}
      {updated > 0 && (
        <p className="text-xs text-neutral-600">
          Varer med samme navn i {target?.name} beholder enhed og gruppe. Mængden fra filen {duplicates === "add" ? `lægges til mængden for ${year}` : `erstatter mængden for ${year}`}.
        </p>
      )}
      {withFactors > 0 && <p className="text-xs text-neutral-600">Nye varer, der har samme navn som en vare med faktorer i et andet workspace, får en kopi af dens faktorer og varekategori.</p>}
      {plan.skipped.length > 0 && (
        <details className="text-xs text-neutral-600">
          <summary className="cursor-pointer">Rækker der springes over</summary>
          <ul className="mt-1 space-y-0.5">
            {plan.skipped.slice(0, 50).map((s) => (
              <li key={s.row}>
                Række {s.row}: {s.reason}
              </li>
            ))}
            {plan.skipped.length > 50 && <li>… og {plan.skipped.length - 50} mere.</li>}
          </ul>
        </details>
      )}

      {error && <p className="text-sm text-red-700">{error}</p>}
      <Button onClick={submit} disabled={busy || plan.lines.length === 0 || (!target && !newName.trim())}>
        {busy ? "Importerer…" : `Importér ${n(plan.lines.length, "vare", "varer")}`}
      </Button>
    </div>
  );
}

function ColumnSelect({ id, label, labels, value, onChange, optional }: { id: string; label: string; labels: string[]; value: number | null; onChange: (v: number | null) => void; optional?: string }) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <Select id={id} value={value === null ? "" : String(value)} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} className="mt-1">
        {optional && <option value="">{optional}</option>}
        {labels.map((l, i) => (
          <option key={i} value={i}>
            {l}
          </option>
        ))}
      </Select>
    </div>
  );
}
