import type { ReactNode } from "react";
import { ActionForm, FieldError, SubmitButton } from "@/components/action-form";
import { Input, Label, Select, Textarea } from "@/components/ui";
import { saveScope3Group, saveScope3Item, saveScope3Supplier } from "@/lib/actions/scope3";
import { SCOPE3_CATEGORIES } from "@/lib/calc/scope3";

type Supplier = { id: string; name: string; cvr: string | null; country: string | null; contactPerson: string | null; email: string | null; phone: string | null; note: string | null };

function Field({ id, name, label, required, children }: { id: string; name: string; label: string; required?: boolean; children: ReactNode }) {
  return (
    <div>
      <Label htmlFor={id}>
        {label}
        {required && <span className="text-red-600"> *</span>}
      </Label>
      <div className="mt-1">{children}</div>
      <FieldError name={name} />
    </div>
  );
}

/** Opret eller ret en leverandør */
export function SupplierForm({ orgId, companyId, supplier, compact }: { orgId: string; companyId: string; supplier?: Supplier; compact?: boolean }) {
  const p = supplier?.id ?? "new-supplier";
  return (
    <ActionForm action={saveScope3Supplier} resetOnSuccess={!supplier} className="space-y-4">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="companyId" value={companyId} />
      {supplier && <input type="hidden" name="id" value={supplier.id} />}
      <div className={compact ? "grid gap-4" : "grid gap-4 sm:grid-cols-2 lg:grid-cols-3"}>
        <Field id={`${p}-name`} name="name" label="Navn" required>
          <Input id={`${p}-name`} name="name" defaultValue={supplier?.name} required />
        </Field>
        <Field id={`${p}-cvr`} name="cvr" label="CVR / VAT-nr.">
          <Input id={`${p}-cvr`} name="cvr" defaultValue={supplier?.cvr ?? ""} />
        </Field>
        <Field id={`${p}-country`} name="country" label="Land">
          <Input id={`${p}-country`} name="country" defaultValue={supplier?.country ?? ""} placeholder="fx Danmark" />
        </Field>
        <Field id={`${p}-contactPerson`} name="contactPerson" label="Kontaktperson">
          <Input id={`${p}-contactPerson`} name="contactPerson" defaultValue={supplier?.contactPerson ?? ""} />
        </Field>
        <Field id={`${p}-email`} name="email" label="E-mail">
          <Input id={`${p}-email`} name="email" type="email" defaultValue={supplier?.email ?? ""} />
        </Field>
        <Field id={`${p}-phone`} name="phone" label="Telefon">
          <Input id={`${p}-phone`} name="phone" defaultValue={supplier?.phone ?? ""} />
        </Field>
        <div className={compact ? undefined : "sm:col-span-2 lg:col-span-3"}>
          <Field id={`${p}-note`} name="note" label="Note">
            <Textarea id={`${p}-note`} name="note" rows={2} defaultValue={supplier?.note ?? ""} />
          </Field>
        </div>
      </div>
      <SubmitButton pendingText={supplier ? "Gemmer…" : "Opretter…"}>{supplier ? "Gem leverandør" : "Opret leverandør"}</SubmitButton>
    </ActionForm>
  );
}

/** Opret eller ret en varegruppe (fælles for koncernen) */
export function GroupForm({ orgId, group }: { orgId: string; group?: { id: string; name: string; category: number; description: string | null } }) {
  const p = group?.id ?? "new-group";
  return (
    <ActionForm action={saveScope3Group} resetOnSuccess={!group} className="space-y-3">
      <input type="hidden" name="orgId" value={orgId} />
      {group && <input type="hidden" name="id" value={group.id} />}
      <Field id={`${p}-name`} name="name" label="Navn" required>
        <Input id={`${p}-name`} name="name" defaultValue={group?.name} placeholder="fx Emballage, Stålkomponenter" required />
      </Field>
      <Field id={`${p}-category`} name="category" label="Scope 3-kategori" required>
        <Select id={`${p}-category`} name="category" defaultValue={String(group?.category ?? 1)}>
          {SCOPE3_CATEGORIES.filter((c) => c.n !== 3).map((c) => (
            <option key={c.n} value={c.n}>
              {c.n}. {c.label}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`${p}-description`} name="description" label="Beskrivelse">
        <Input id={`${p}-description`} name="description" defaultValue={group?.description ?? ""} />
      </Field>
      <SubmitButton pendingText="Gemmer…">{group ? "Gem gruppe" : "Opret gruppe"}</SubmitButton>
    </ActionForm>
  );
}

export const UNIT_SUGGESTIONS = ["stk", "kg", "ton", "liter", "m³", "m²", "m", "kWh", "kr.", "tonkm"];

/** Opret eller ret en vare */
export function ItemForm({
  orgId,
  supplierId,
  groups,
  workspaces,
  item,
}: {
  orgId: string;
  supplierId: string;
  groups: { id: string; name: string; category: number }[];
  workspaces: { id: string; name: string }[];
  item?: { id: string; name: string; unit: string; groupId: string | null; note: string | null; workspaceId: string | null };
}) {
  const p = item?.id ?? "new-item";
  return (
    <ActionForm action={saveScope3Item} resetOnSuccess={!item} className="space-y-4">
      <input type="hidden" name="orgId" value={orgId} />
      <input type="hidden" name="supplierId" value={supplierId} />
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field id={`${p}-workspaceId`} name="workspaceId" label="Workspace">
          <Select id={`${p}-workspaceId`} name="workspaceId" defaultValue={item?.workspaceId ?? workspaces[0]?.id ?? "new"}>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
            <option value="new">Nyt workspace</option>
          </Select>
        </Field>
        <Field id={`${p}-name`} name="name" label="Vare" required>
          <Input id={`${p}-name`} name="name" defaultValue={item?.name} placeholder="fx Bølgepapkasse 40×30" required />
        </Field>
        <Field id={`${p}-unit`} name="unit" label="Enhed for mængden" required>
          <Input id={`${p}-unit`} name="unit" defaultValue={item?.unit ?? ""} list={`${p}-units`} placeholder="fx stk, kg, kr." required />
          <datalist id={`${p}-units`}>
            {UNIT_SUGGESTIONS.map((u) => (
              <option key={u} value={u} />
            ))}
          </datalist>
        </Field>
        <Field id={`${p}-groupId`} name="groupId" label="Gruppe i rapporten">
          <Select id={`${p}-groupId`} name="groupId" defaultValue={item?.groupId ?? ""}>
            <option value="">Ingen gruppe (Øvrige indkøbte varer)</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} (kat. {g.category})
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${p}-note`} name="note" label="Note">
          <Input id={`${p}-note`} name="note" defaultValue={item?.note ?? ""} placeholder="fx varenummer" />
        </Field>
      </div>
      <SubmitButton pendingText="Gemmer…">{item ? "Gem vare" : "Tilføj vare"}</SubmitButton>
    </ActionForm>
  );
}
