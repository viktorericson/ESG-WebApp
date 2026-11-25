"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ActionForm, FieldError, SubmitButton } from "@/components/action-form";
import { AddressInput } from "@/components/address-input";
import { PencilIcon } from "@/components/editable-row";
import { cx, Input, Label, Select, Textarea } from "@/components/ui";
import type { ActionState } from "@/lib/validation";

type Action = (prev: ActionState, fd: FormData) => Promise<ActionState>;

export type Option = { value: string; label: string; group?: string };

export type FieldDef = {
  name: string;
  label: string;
  type: "text" | "email" | "date" | "textarea" | "select" | "checkboxes" | "address";
  required?: boolean;
  options?: Option[];
  placeholder?: string;
  hint?: string;
  /** Liste med forslag (datalist) til tekstfelter */
  suggestions?: string[];
  defaultValue?: string | string[];
  wide?: boolean;
  /** Valglister: opret en manglende række direkte herfra (fx en underlokation, man har glemt) */
  create?: CreateDef[];
};

/** Formularen bag "+ Ny …" ved en valgliste. Den nye række vælges automatisk, når den er oprettet. */
export type CreateDef = {
  /** Knaptekst, fx "Ny underlokation" */
  label: string;
  action: Action;
  fields: FieldDef[];
  hidden: Record<string, string>;
  submitLabel: string;
  /** Sættes foran den nye rækkes id i valglisten, fx "inventory:" */
  valuePrefix?: string;
};

/** Formular til én stamdatarække, bygget ud fra feltbeskrivelser */
export function PcfForm({
  action,
  fields,
  hidden,
  submitLabel,
  resetOnSuccess,
  onDone,
  onSuccess,
}: {
  action: Action;
  fields: FieldDef[];
  hidden: Record<string, string>;
  submitLabel: string;
  resetOnSuccess?: boolean;
  onDone?: () => void;
  onSuccess?: (state: ActionState) => void;
}) {
  const uid = useId();
  return (
    <ActionForm action={action} resetOnSuccess={resetOnSuccess} onSuccess={onSuccess} className="space-y-4">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map((f) => {
          const id = `${uid}-${f.name}`;
          const dv = f.defaultValue;
          return (
            <div key={f.name} className={cx(f.wide || f.type === "checkboxes" || f.type === "textarea" ? "sm:col-span-2 lg:col-span-3" : undefined)}>
              {f.type === "checkboxes" ? (
                <fieldset>
                  <legend className="text-sm font-medium text-neutral-800">
                    {f.label}
                    {f.required && <span className="text-red-600"> *</span>}
                  </legend>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                    {f.options?.map((o) => (
                      <label key={o.value} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name={f.name} value={o.value} defaultChecked={Array.isArray(dv) && dv.includes(o.value)} className="size-4 accent-brand-600" />
                        {o.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ) : f.type === "select" ? (
                <SelectField id={id} field={f} />
              ) : (
                <>
                  <Label htmlFor={id}>
                    {f.label}
                    {f.required && <span className="text-red-600"> *</span>}
                  </Label>
                  <div className="mt-1">
                    {f.type === "address" ? (
                      <AddressInput id={id} name={f.name} required={f.required} defaultValue={typeof dv === "string" ? dv : ""} placeholder={f.placeholder} />
                    ) : f.type === "textarea" ? (
                      <Textarea id={id} name={f.name} rows={2} defaultValue={typeof dv === "string" ? dv : ""} placeholder={f.placeholder} />
                    ) : (
                      <>
                        <Input
                          id={id}
                          name={f.name}
                          type={f.type}
                          defaultValue={typeof dv === "string" ? dv : ""}
                          placeholder={f.placeholder}
                          list={f.suggestions ? `${id}-list` : undefined}
                          autoComplete="off"
                        />
                        {f.suggestions && (
                          <datalist id={`${id}-list`}>
                            {f.suggestions.map((s) => (
                              <option key={s} value={s} />
                            ))}
                          </datalist>
                        )}
                      </>
                    )}
                  </div>
                  {f.hint && <p className="mt-1 text-xs text-neutral-500">{f.hint}</p>}
                </>
              )}
              <FieldError name={f.name} />
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-2">
        <SubmitButton>{submitLabel}</SubmitButton>
        {onDone && (
          <button type="button" onClick={onDone} className="rounded-md px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-100">
            Luk
          </button>
        )}
      </div>
    </ActionForm>
  );
}

/** Valgliste med valgfri "+ Ny …"-knapper. Feltet forbliver ukontrolleret, så formularens nulstilling virker. */
function SelectField({ id, field: f }: { id: string; field: FieldDef }) {
  const ref = useRef<HTMLSelectElement>(null);
  const pick = useRef<string | null>(null);
  const [creating, setCreating] = useState<CreateDef | null>(null);
  const dv = typeof f.defaultValue === "string" ? f.defaultValue : "";

  // Vælg den nye række, så snart den findes i listen (den kommer med, når siden genindlæses efter oprettelsen)
  const applyPick = () => {
    const el = ref.current;
    const v = pick.current;
    if (!el || !v || ![...el.options].some((o) => o.value === v)) return;
    el.value = v;
    pick.current = null;
  };
  useEffect(applyPick, [f.options]);

  return (
    <>
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>
          {f.label}
          {f.required && <span className="text-red-600"> *</span>}
        </Label>
        {f.create && (
          <span className="flex shrink-0 gap-2">
            {f.create.map((c) => (
              <button key={c.label} type="button" onClick={() => setCreating(c)} className="text-xs font-medium text-brand-700 hover:underline">
                + {c.label}
              </button>
            ))}
          </span>
        )}
      </div>
      <div className="mt-1">
        <Select ref={ref} id={id} name={f.name} defaultValue={dv}>
          {!f.required && <option value="">–</option>}
          {f.required && !dv && (
            <option value="" disabled>
              {f.options?.length ? "Vælg…" : f.create ? "Ingen endnu – opret en ny" : "Ingen at vælge"}
            </option>
          )}
          <SelectOptions options={f.options ?? []} />
        </Select>
      </div>
      {f.hint && <p className="mt-1 text-xs text-neutral-500">{f.hint}</p>}
      {creating && (
        <CreateDialog
          def={creating}
          onClose={() => setCreating(null)}
          onCreated={(newId) => {
            pick.current = `${creating.valuePrefix ?? ""}${newId}`;
            setCreating(null);
            applyPick();
          }}
        />
      )}
    </>
  );
}

/** Lille modal med en oprettelsesformular. Lægges i <body>, så den ikke ender som en formular inde i en formular. */
function CreateDialog({ def, onClose, onCreated }: { def: CreateDef; onClose: () => void; onCreated: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-[min(48rem,calc(100vw-2rem))] rounded-xl border border-neutral-200 p-0 shadow-2xl backdrop:bg-neutral-900/40"
    >
      {/* React lader hændelser boble gennem portaler: stop dem her, så den ydre formular ikke indsendes */}
      <div onSubmit={(e) => e.stopPropagation()} className="max-h-[85vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4 border-b border-neutral-200 px-5 py-3">
          <h2 id={titleId} className="font-semibold">
            {def.label}
          </h2>
          <button type="button" onClick={onClose} className="rounded-md px-2 py-1 text-sm text-neutral-600 hover:bg-neutral-100">
            Luk
          </button>
        </div>
        <div className="px-5 py-4">
          <PcfForm action={def.action} fields={def.fields} hidden={def.hidden} submitLabel={def.submitLabel} onSuccess={(st) => st.id && onCreated(st.id)} />
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

function SelectOptions({ options }: { options: Option[] }) {
  const groups = [...new Set(options.map((o) => o.group))];
  if (groups.length === 1 && groups[0] === undefined) {
    return options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ));
  }
  return groups.map((g) => (
    <optgroup key={g ?? ""} label={g ?? ""}>
      {options
        .filter((o) => o.group === g)
        .map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
    </optgroup>
  ));
}

/** Tabelrække, der folder en redigeringsformular ud under sig */
export function PcfRow({ cells, grid, editor, editLabel, muted }: { cells: ReactNode[]; grid: string; editor?: ReactNode; editLabel: string; muted?: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className={cx("px-5 py-2.5", open && "bg-neutral-50/70")}>
      <div className={cx("grid items-center gap-x-3 gap-y-1 text-sm", grid, muted && "text-neutral-500")}>
        {cells.map((c, i) => (
          <div key={i} className="min-w-0 break-words">
            {c}
          </div>
        ))}
        <div className="flex justify-end">
          {editor && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-controls={id}
              aria-label={editLabel}
              title={editLabel}
              className={cx("rounded-md p-1.5 transition-colors", open ? "bg-brand-50 text-brand-700" : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800")}
            >
              <PencilIcon />
            </button>
          )}
        </div>
      </div>
      {editor && open && (
        <div id={id} className="mt-3 rounded-lg border border-neutral-200 bg-white p-4">
          {editor}
        </div>
      )}
    </li>
  );
}

/** Slet-knap med bekræftelse */
export function DeleteButton({ action, hidden, confirm, label = "Slet" }: { action: Action; hidden: Record<string, string>; confirm: string; label?: string }) {
  return (
    <ActionForm action={action} confirm={confirm} className="mt-4 border-t border-neutral-200 pt-3">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SubmitButton variant="secondary" pendingText="Sletter…" className="text-red-700">
        {label}
      </SubmitButton>
    </ActionForm>
  );
}

/** "Tilføj"-sektion nederst i en tabel. Åben fra start, når tabellen er tom. */
export function AddSection({ label, children, defaultOpen }: { label: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  return (
    <div className="border-t border-neutral-200 px-5 py-3">
      {open ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">{label}</h3>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md px-2 py-1 text-sm text-neutral-600 hover:bg-neutral-100">
              Luk
            </button>
          </div>
          {children}
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="text-sm font-medium text-brand-700 hover:underline">
          + {label}
        </button>
      )}
    </div>
  );
}

/** Vælg selskab: skifter side, så snart der vælges */
export function CompanyPicker({ companies, value, baseHref }: { companies: { id: string; name: string }[]; value: string; baseHref: string }) {
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="font-medium text-neutral-700">Selskab</span>
      <Select value={value} onChange={(e) => router.push(`${baseHref}${baseHref.includes("?") ? "&" : "?"}company=${e.target.value}`)} className="w-auto min-w-56">
        {companies.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </Select>
    </label>
  );
}
