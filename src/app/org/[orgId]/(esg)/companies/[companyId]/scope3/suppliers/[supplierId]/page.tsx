import Link from "next/link";
import { ActionForm, FieldError, SubmitButton } from "@/components/action-form";
import { EditableRow } from "@/components/editable-row";
import { PeriodSwitcher } from "@/components/module-list";
import { FactorPicker } from "@/components/pcf/factor-picker";
import { Scope3Documents } from "@/components/scope3/documents";
import { FamilyBar, ItemCheckbox, SectionCheckbox } from "@/components/scope3/family-bar";
import { ItemForm, SupplierForm } from "@/components/scope3/forms";
import { Scope3ItemImport } from "@/components/scope3/item-import";
import { Badge, Card, CardHeader, EmptyState, Input, Label, PageHeader, Select, Textarea } from "@/components/ui";
import {
  archiveScope3Item,
  archiveScope3Supplier,
  deleteScope3Family,
  deleteScope3Workspace,
  removeScope3FamilyFactor,
  removeScope3ItemFactor,
  saveScope3Contact,
  saveScope3Family,
  saveScope3FamilyFactorAmount,
  saveScope3FamilyNote,
  saveScope3Workspace,
  saveScope3ItemFactorAmount,
  saveScope3Quantity,
} from "@/lib/actions/scope3";
import { itemKgPerUnit, UNGROUPED_LABEL } from "@/lib/calc/scope3-items";
import { deny } from "@/lib/auth";
import { db } from "@/lib/db";
import { FACTOR_KIND_SHORT, formatFactor, viewAssignment } from "@/lib/pcf/factors";
import { getPeriods, pickPeriod } from "@/lib/periods";
import { scope3SupplierAccess } from "@/lib/scope3/access";
import { itemFactorInclude } from "@/lib/scope3/data";
import { SCOPE3_CONTACT_LABELS, SCOPE3_CONTACT_STATUSES, SCOPE3_CONTACT_TONES } from "@/lib/scope3/labels";

export const metadata = { title: "Leverandør" };

const fmt = (n: number, d = 2) => new Intl.NumberFormat("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
const plain = (n: number) => new Intl.NumberFormat("da-DK", { maximumFractionDigits: 6, useGrouping: false }).format(n);
const isoDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

export default async function Scope3SupplierPage({ params, searchParams }: PageProps<"/org/[orgId]/companies/[companyId]/scope3/suppliers/[supplierId]">) {
  const { orgId, companyId, supplierId } = await params;
  const { period: periodParam } = await searchParams;
  const ctx = await scope3SupplierAccess(orgId, supplierId);
  if (!ctx || ctx.company.id !== companyId || ctx.supplier.archivedAt) deny();
  const { company, supplier, canEdit } = ctx;

  const periods = await getPeriods(orgId);
  const period = pickPeriod(periods, periodParam);
  const base = `/org/${orgId}/companies/${companyId}/scope3`;
  const q = period ? `?period=${period.id}` : "";

  const [groups, contact, documents, items, families, workspaces] = await Promise.all([
    db.scope3Group.findMany({ where: { organizationId: orgId }, orderBy: [{ category: "asc" }, { name: "asc" }], select: { id: true, name: true, category: true } }),
    period ? db.scope3SupplierContact.findUnique({ where: { supplierId_periodId: { supplierId, periodId: period.id } } }) : null,
    period
      ? db.scope3Document.findMany({ where: { supplierId, periodId: period.id }, orderBy: { createdAt: "desc" }, include: { uploadedBy: { select: { name: true, email: true } } } })
      : [],
    db.scope3Item.findMany({
      where: { supplierId, archivedAt: null },
      orderBy: { name: "asc" },
      include: {
        group: true,
        family: { select: { name: true } },
        factors: { include: itemFactorInclude, orderBy: { createdAt: "asc" } },
        quantities: period ? { where: { periodId: period.id } } : { take: 0 },
      },
    }),
    db.scope3ItemFamily.findMany({
      where: { supplierId },
      orderBy: { name: "asc" },
      include: { factors: { include: { ...itemFactorInclude, itemFactors: { where: { ownAmount: true }, select: { id: true } } }, orderBy: { createdAt: "asc" } } },
    }),
    db.scope3Workspace.findMany({ where: { supplierId }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
  ]);
  const status = contact?.status ?? "NOT_CONTACTED";
  const tone = SCOPE3_CONTACT_TONES[status];

  const rows = items.map((it) => {
    const factors = it.factors.map((f) => ({ id: f.id, amount: f.amount, formula: f.amountFormula, inherited: !!f.familyFactorId, ownAmount: f.ownAmount, view: viewAssignment(f) }));
    const kgPerUnit = itemKgPerUnit(factors.map((f) => ({ amount: f.amount, kgPerUnit: f.view?.total ?? null })));
    const quantity = it.quantities[0]?.quantity ?? null;
    return { it, factors, kgPerUnit, quantity, tCO2e: quantity !== null && kgPerUnit !== null ? (quantity * kgPerUnit) / 1000 : null };
  });
  const total = rows.reduce((s, r) => s + (r.tCO2e ?? 0), 0);
  type Row = (typeof rows)[number];

  const familySections = families.map((fam) => {
    const famRows = rows.filter((r) => r.it.familyId === fam.id);
    const famFactors = fam.factors.map((f) => ({ id: f.id, amount: f.amount, formula: f.amountFormula, view: viewAssignment(f), own: f.itemFactors.length }));
    return { fam, famRows, famFactors, famTotal: famRows.reduce((s, r) => s + (r.tCO2e ?? 0), 0) };
  });
  const familyIds = new Set(families.map((f) => f.id));
  const sum = (rs: Row[]) => rs.reduce((s, r) => s + (r.tCO2e ?? 0), 0);
  const count = (n: number) => (n === 1 ? "1 vare" : `${n} varer`);
  /** Samme vare i flere workspaces tæller én gang: "5 unikke varer (10 i alt)" */
  const uniqueCount = (rs: Row[]) => {
    const unique = new Set(rs.map((r) => r.it.name.trim().toLowerCase())).size;
    return unique === rs.length ? count(rs.length) : `${unique} ${unique === 1 ? "unik vare" : "unikke varer"} (${rs.length} i alt)`;
  };

  // Varer, hvis workspace mangler (bør ikke ske), vises i et eget afsnit uden redigering
  const wsIds = new Set(workspaces.map((w) => w.id));
  const orphans = rows.filter((r) => !r.it.workspaceId || !wsIds.has(r.it.workspaceId));
  const workspaceSections = [
    ...workspaces.map((w) => ({ ws: w as { id: string; name: string } | null, wsRows: rows.filter((r) => r.it.workspaceId === w.id) })),
    ...(orphans.length ? [{ ws: null, wsRows: orphans }] : []),
  ].map(({ ws, wsRows }) => ({
    ws,
    wsRows,
    fams: familySections.map((fs) => ({ ...fs, rows: wsRows.filter((r) => r.it.familyId === fs.fam.id) })).filter((f) => f.rows.length > 0),
    ungrouped: wsRows.filter((r) => !r.it.familyId || !familyIds.has(r.it.familyId)),
  }));
  const wsOptions = workspaces.map((w) => ({ id: w.id, name: w.name }));
  // Samme regel som copyFactorsFromNamesakes: den nyeste vare med faktorer eller varekategori vinder
  const factorSources: Record<string, string> = {};
  for (const it of [...items].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
    const k = it.name.trim().toLowerCase();
    if (!(k in factorSources) && (it.factors.length > 0 || it.familyId)) factorSources[k] = workspaces.find((w) => w.id === it.workspaceId)?.name ?? "et andet workspace";
  }

  const renderItem = ({ it, factors, kgPerUnit, quantity, tCO2e }: Row) => (
    <li key={it.id} data-scope3-item={it.name} className="space-y-3 px-5 py-4">
      <EditableRow
        editLabel={`Redigér ${it.name}`}
        editor={
          canEdit && (
            <div className="space-y-3 rounded-md bg-neutral-50 p-4">
              <ItemForm orgId={orgId} supplierId={supplierId} groups={groups} workspaces={wsOptions} item={it} />
              <ActionForm action={archiveScope3Item} confirm={`Fjern varen "${it.name}"? Mængderne for tidligere år tælles så heller ikke med.`}>
                <input type="hidden" name="orgId" value={orgId} />
                <input type="hidden" name="id" value={it.id} />
                <SubmitButton variant="danger" pendingText="Fjerner…">
                  Fjern vare
                </SubmitButton>
              </ActionForm>
            </div>
          )
        }
      >
        {canEdit && <ItemCheckbox id={it.id} name={it.name} />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{it.name}</span>
            <Badge>{it.group ? `${it.group.name} · kat. ${it.group.category}` : UNGROUPED_LABEL}</Badge>
          </div>
          <p className="mt-0.5 text-xs text-neutral-500">
            Enhed: {it.unit}
            {it.note ? ` · ${it.note}` : ""}
          </p>
        </div>
        <div className="text-right text-sm tabular-nums">
          <p className="font-medium">{tCO2e !== null ? `${fmt(tCO2e)} t CO₂e` : "–"}</p>
          <p className="text-xs text-neutral-500">{kgPerUnit !== null ? `${formatFactor(kgPerUnit)} kg CO₂e pr. ${it.unit}` : "Mangler faktor"}</p>
        </div>
      </EditableRow>

      {period && (
        <ActionForm action={saveScope3Quantity} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="orgId" value={orgId} />
          <input type="hidden" name="itemId" value={it.id} />
          <input type="hidden" name="periodId" value={period.id} />
          <div>
            <Label htmlFor={`${it.id}-qty`} className="text-xs text-neutral-600">
              Indkøbt mængde {period.year} ({it.unit})
            </Label>
            <Input id={`${it.id}-qty`} name="quantity" inputMode="decimal" defaultValue={quantity === null ? "" : plain(quantity)} disabled={!canEdit} className="mt-1 w-40 py-1.5" />
            <FieldError name="quantity" />
          </div>
          {canEdit && (
            <SubmitButton variant="secondary" className="py-1.5">
              Gem mængde
            </SubmitButton>
          )}
        </ActionForm>
      )}

      <div className="rounded-md border border-neutral-200">
        <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 px-3 py-1.5">
          <p className="text-xs font-medium text-neutral-600">Emissionsfaktorer (ækvivalenter)</p>
          {period && (
            <FactorPicker
              orgId={orgId}
              scope3ItemId={it.id}
              lineLabel={`${supplier.name} › ${it.name}`}
              hint={{ q: it.name.split(/\s+/)[0] ?? "", library: "KLIMAKOMPASSET" }}
              year={period.year}
              disabled={!canEdit}
            />
          )}
        </div>
        {factors.length === 0 ? (
          <p className="px-3 py-2 text-xs text-neutral-500">Ingen faktorer endnu.</p>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {factors.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-sm">
                <div className="min-w-48 flex-1">
                  <p>
                    {f.view ? (
                      <>
                        <span className="mr-1.5 rounded bg-neutral-100 px-1 text-xs text-neutral-600">{FACTOR_KIND_SHORT[f.view.kind]}</span>
                        {f.view.title}
                      </>
                    ) : (
                      "Ukendt faktor"
                    )}
                    {f.inherited && (
                      <span className="ml-2 rounded bg-brand-50 px-1.5 py-0.5 text-xs text-brand-700" title="Kommer fra varekategorien. Tøm mængdefeltet for at bruge varekategoriens standardmængde.">
                        {it.family?.name ?? "Varekategori"}
                        {f.ownAmount ? " · egen mængde" : ""}
                      </span>
                    )}
                  </p>
                  {f.view && (
                    <p className="text-xs text-neutral-500">
                      {formatFactor(f.view.total)} kg CO₂e/{f.view.unit}
                      {f.view.subtitle ? ` · ${f.view.subtitle}` : ""}
                    </p>
                  )}
                </div>
                <ActionForm action={saveScope3ItemFactorAmount} className="flex items-center gap-2">
                  <input type="hidden" name="orgId" value={orgId} />
                  <input type="hidden" name="id" value={f.id} />
                  <Input
                    key={f.formula ?? f.amount}
                    name="amount"
                    aria-label={`${f.view?.unit ?? "Enheder"} pr. ${it.unit}`}
                    title={f.inherited ? "Tal eller regnestykke. Tøm feltet for at bruge varekategoriens standardmængde." : "Tal eller regnestykke, fx =8*0,180*18"}
                    defaultValue={f.formula ?? plain(f.amount)}
                    disabled={!canEdit}
                    className={f.formula ? "w-48 py-1 font-mono text-xs" : "w-24 py-1"}
                  />
                  <span className="text-xs text-neutral-600">
                    {f.formula && <span className="font-medium tabular-nums text-neutral-800">= {plain(f.amount)} </span>}
                    {f.view?.unit ?? ""} pr. {it.unit}
                  </span>
                  {canEdit && (
                    <SubmitButton variant="ghost" className="px-2 py-1 text-xs">
                      Gem
                    </SubmitButton>
                  )}
                  <FieldError name="amount" />
                </ActionForm>
                <span className="w-36 text-right text-xs tabular-nums text-neutral-600">{f.view ? `= ${formatFactor(f.amount * f.view.total)} kg CO₂e/${it.unit}` : ""}</span>
                {canEdit && !f.inherited && (
                  <ActionForm action={removeScope3ItemFactor}>
                    <input type="hidden" name="orgId" value={orgId} />
                    <input type="hidden" name="id" value={f.id} />
                    <SubmitButton variant="ghost" pendingText="…" className="px-2 py-1 text-xs text-neutral-500 hover:text-red-600" aria-label={`Fjern faktoren fra ${it.name}`}>
                      Fjern
                    </SubmitButton>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );

  return (
    <>
      <Link href={`${base}${q}`} className="text-sm text-neutral-600 hover:text-neutral-900">
        ← Scope 3: leverandører ({company.name})
      </Link>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {supplier.name}
            <Badge tone={tone.tone} icon={tone.icon}>
              {SCOPE3_CONTACT_LABELS[status]}
            </Badge>
          </span>
        }
        description={[supplier.contactPerson, supplier.email, supplier.phone, supplier.country].filter(Boolean).join(" · ") || undefined}
        action={period && <PeriodSwitcher periods={periods} current={period.id} hrefFor={(id) => `${base}/suppliers/${supplierId}?period=${id}`} />}
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <CardHeader
              title={`Varer${period ? ` ${period.year}` : ""}`}
              description="Hver vare beregnes som en lille PCF: årets mængde × de tilknyttede emissionsfaktorer. Angiv for hver faktor, hvor mange af faktorens enheder én vare svarer til (fx 2,5 kg stål pr. stk). Start med = for at regne, fx =8*0,180*18."
            />
            {rows.length === 0 && workspaces.length === 0 ? (
              <EmptyState>Ingen varer endnu.</EmptyState>
            ) : (
              <>
                {canEdit && <FamilyBar orgId={orgId} supplierId={supplierId} families={families.map((f) => ({ id: f.id, name: f.name }))} />}
                {familySections.length > 0 && (
                  <section aria-label="Varekategorier" className="border-b border-neutral-200">
                    <div className="bg-neutral-50 px-5 py-2">
                      <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Varekategorier · fælles for alle workspaces</p>
                    </div>
                    <ul className="divide-y divide-neutral-200">
                      {familySections.map(({ fam, famRows, famFactors, famTotal }) => (
                        <li key={fam.id}>
                          <details className="group/cat">
                            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 hover:bg-neutral-50 [&::-webkit-details-marker]:hidden">
                              <span aria-hidden="true" className="inline-block text-brand-700 transition-transform group-open/cat:rotate-90">
                                ▸
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="font-semibold">{fam.name}</span>
                                <span className="ml-2 text-xs text-neutral-500">
                                  {uniqueCount(famRows)} ·{" "}
                                  {famFactors.length === 0 ? <span className="text-amber-700">ingen fælles faktor</span> : famFactors.map((f) => f.view?.title ?? "Ukendt faktor").join(", ")}
                                </span>
                                {fam.note && <span className="mt-0.5 block truncate text-xs italic text-neutral-600 group-open/cat:hidden">Note: {fam.note}</span>}
                              </span>
                              <span className="text-sm font-medium tabular-nums">{period ? `${fmt(famTotal)} t CO₂e` : ""}</span>
                            </summary>
                            <div className="space-y-3 bg-brand-50/40 px-5 pb-4 pt-1">
                              <EditableRow
                                editLabel={`Redigér varekategorien ${fam.name}`}
                                editor={
                                  canEdit && (
                                    <div className="space-y-3 rounded-md bg-white p-4">
                                      <ActionForm action={saveScope3Family} className="flex flex-wrap items-end gap-2">
                                        <input type="hidden" name="orgId" value={orgId} />
                                        <input type="hidden" name="id" value={fam.id} />
                                        <div>
                                          <Label htmlFor={`${fam.id}-name`}>Navn</Label>
                                          <Input id={`${fam.id}-name`} name="name" defaultValue={fam.name} maxLength={120} className="mt-1 w-56" />
                                          <FieldError name="name" />
                                        </div>
                                        <SubmitButton variant="secondary">Gem navn</SubmitButton>
                                      </ActionForm>
                                      <ActionForm action={deleteScope3Family} confirm={`Slet varekategorien "${fam.name}"? Varerne bliver liggende og beholder faktorerne som deres egne.`}>
                                        <input type="hidden" name="orgId" value={orgId} />
                                        <input type="hidden" name="id" value={fam.id} />
                                        <SubmitButton variant="danger" pendingText="Sletter…">
                                          Slet varekategori
                                        </SubmitButton>
                                      </ActionForm>
                                    </div>
                                  )
                                }
                              >
                                <p className="min-w-0 flex-1 text-xs text-neutral-500">Varekategori · bruges af {uniqueCount(famRows)} på tværs af workspaces</p>
                              </EditableRow>
                              <div className="rounded-md border border-brand-100 bg-white">
                                <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-50 px-3 py-1.5">
                                  <p className="text-xs font-medium text-neutral-600">Fælles emissionsfaktorer – gælder alle varer i {fam.name}</p>
                                  {period && (
                                    <FactorPicker
                                      orgId={orgId}
                                      scope3FamilyId={fam.id}
                                      lineLabel={`${supplier.name} › ${fam.name} (alle varer)`}
                                      hint={{ q: fam.name.split(/\s+/)[0] ?? "", library: "KLIMAKOMPASSET" }}
                                      year={period.year}
                                      disabled={!canEdit}
                                    />
                                  )}
                                </div>
                                {famFactors.length === 0 ? (
                                  <p className="px-3 py-2 text-xs text-neutral-500">Ingen fælles faktorer endnu. Tilføj en, så får alle varerne den.</p>
                                ) : (
                                  <ul className="divide-y divide-neutral-100">
                                    {famFactors.map((f) => (
                                      <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-sm">
                                        <div className="min-w-48 flex-1">
                                          <p>
                                            {f.view ? (
                                              <>
                                                <span className="mr-1.5 rounded bg-neutral-100 px-1 text-xs text-neutral-600">{FACTOR_KIND_SHORT[f.view.kind]}</span>
                                                {f.view.title}
                                              </>
                                            ) : (
                                              "Ukendt faktor"
                                            )}
                                          </p>
                                          {f.view && (
                                            <p className="text-xs text-neutral-500">
                                              {formatFactor(f.view.total)} kg CO₂e/{f.view.unit}
                                              {f.view.subtitle ? ` · ${f.view.subtitle}` : ""}
                                            </p>
                                          )}
                                        </div>
                                        <ActionForm action={saveScope3FamilyFactorAmount} className="flex items-center gap-2">
                                          <input type="hidden" name="orgId" value={orgId} />
                                          <input type="hidden" name="id" value={f.id} />
                                          <Input
                                            key={f.formula ?? f.amount}
                                            name="amount"
                                            aria-label={`Standard: ${f.view?.unit ?? "enheder"} pr. vare`}
                                            title="Standardmængde pr. vare. Tal eller regnestykke, fx =8*0,080"
                                            defaultValue={f.formula ?? plain(f.amount)}
                                            disabled={!canEdit}
                                            className={f.formula ? "w-48 py-1 font-mono text-xs" : "w-24 py-1"}
                                          />
                                          <span className="text-xs text-neutral-600">
                                            {f.formula && <span className="font-medium tabular-nums text-neutral-800">= {plain(f.amount)} </span>}
                                            {f.view?.unit ?? ""} pr. vare (standard)
                                          </span>
                                          {canEdit && (
                                            <SubmitButton variant="ghost" className="px-2 py-1 text-xs">
                                              Gem
                                            </SubmitButton>
                                          )}
                                          <FieldError name="amount" />
                                        </ActionForm>
                                        {f.own > 0 && <span className="text-xs text-neutral-500">{f.own === 1 ? "1 vare har egen mængde" : `${f.own} varer har egen mængde`}</span>}
                                        {canEdit && (
                                          <ActionForm action={removeScope3FamilyFactor} confirm={`Fjern faktoren fra ${fam.name} og alle dens varer?`}>
                                            <input type="hidden" name="orgId" value={orgId} />
                                            <input type="hidden" name="id" value={f.id} />
                                            <SubmitButton variant="ghost" pendingText="…" className="px-2 py-1 text-xs text-neutral-500 hover:text-red-600" aria-label={`Fjern faktoren fra ${fam.name}`}>
                                              Fjern
                                            </SubmitButton>
                                          </ActionForm>
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                              <ActionForm action={saveScope3FamilyNote} className="space-y-1.5">
                                <input type="hidden" name="orgId" value={orgId} />
                                <input type="hidden" name="id" value={fam.id} />
                                <Label htmlFor={`${fam.id}-note`} className="text-xs text-neutral-600">
                                  Note – hvorfor er faktoren valgt?
                                </Label>
                                <Textarea
                                  id={`${fam.id}-note`}
                                  name="note"
                                  rows={2}
                                  maxLength={2000}
                                  defaultValue={fam.note ?? ""}
                                  disabled={!canEdit}
                                  className="bg-white text-sm"
                                  placeholder="fx Der findes ingen faktor for bolsjer, så faktoren for karameller er brugt, fordi de har næsten samme indhold af sukker og glukosesirup."
                                />
                                {canEdit && (
                                  <SubmitButton variant="secondary" className="py-1.5" pendingText="Gemmer…">
                                    Gem note
                                  </SubmitButton>
                                )}
                              </ActionForm>
                            </div>
                          </details>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {workspaceSections.map(({ ws, wsRows, fams, ungrouped }) => (
                  <details key={ws?.id ?? "orphans"} open data-scope3-workspace className="group/ws border-b border-neutral-200">
                    <summary className="flex cursor-pointer list-none items-center gap-3 bg-neutral-100/70 px-5 py-3 hover:bg-neutral-100 [&::-webkit-details-marker]:hidden">
                      <span aria-hidden="true" className="inline-block text-brand-700 transition-transform group-open/ws:rotate-90">
                        ▸
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="font-semibold">{ws?.name ?? "Uden workspace"}</span>
                        <span className="ml-2 text-xs text-neutral-500">Workspace · {count(wsRows.length)}</span>
                      </span>
                      <span className="text-sm font-medium tabular-nums">{period ? `${fmt(sum(wsRows))} t CO₂e` : ""}</span>
                    </summary>
                    {ws && canEdit && (
                      <div className="border-t border-neutral-200 px-5 py-2">
                        <EditableRow
                          editLabel={`Redigér workspacet ${ws.name}`}
                          editor={
                            <div className="space-y-3 rounded-md bg-neutral-50 p-4">
                              <ActionForm action={saveScope3Workspace} className="flex flex-wrap items-end gap-2">
                                <input type="hidden" name="orgId" value={orgId} />
                                <input type="hidden" name="id" value={ws.id} />
                                <div>
                                  <Label htmlFor={`${ws.id}-name`}>Navn</Label>
                                  <Input id={`${ws.id}-name`} name="name" defaultValue={ws.name} maxLength={120} className="mt-1 w-72" />
                                  <FieldError name="name" />
                                </div>
                                <SubmitButton variant="secondary">Gem navn</SubmitButton>
                              </ActionForm>
                              <ActionForm action={deleteScope3Workspace} confirm={`Slet workspacet "${ws.name}" og ${count(wsRows.length)} i det? Mængderne tælles så ikke længere med.`}>
                                <input type="hidden" name="orgId" value={orgId} />
                                <input type="hidden" name="id" value={ws.id} />
                                <SubmitButton variant="danger" pendingText="Sletter…">
                                  Slet workspace og varer
                                </SubmitButton>
                              </ActionForm>
                            </div>
                          }
                        >
                          {wsRows.length > 0 && <SectionCheckbox itemIds={wsRows.map((r) => r.it.id)} label={`Markér alle varer i ${ws.name}`} />}
                          <p className="min-w-0 flex-1 text-xs text-neutral-500">{wsRows.length === 0 ? "Ingen varer i workspacet." : "Omdøb eller slet workspacet med blyanten."}</p>
                        </EditableRow>
                      </div>
                    )}
                    {fams.map(({ fam, famFactors, rows: famRows }) => (
                      <section key={fam.id} data-scope3-family={fam.name} className="border-t border-neutral-200">
                        <details className="group/fam">
                          <summary className="flex cursor-pointer list-none items-center gap-3 bg-brand-50/40 px-5 py-2.5 hover:bg-brand-50 [&::-webkit-details-marker]:hidden">
                            {canEdit && <SectionCheckbox itemIds={famRows.map((r) => r.it.id)} label={`Markér alle varer i ${fam.name}`} />}
                            <span aria-hidden="true" className="inline-block text-brand-700 transition-transform group-open/fam:rotate-90">
                              ▸
                            </span>
                            <span className="min-w-0 flex-1 text-sm">
                              <span className="font-medium">{fam.name}</span>
                              <span className="ml-2 text-xs text-neutral-500">
                                Varekategori · {count(famRows.length)}
                                {famFactors.length > 0 ? ` · ${famFactors.map((f) => f.view?.title ?? "Ukendt faktor").join(", ")}` : ""}
                              </span>
                              {fam.note && <span className="mt-0.5 block text-xs italic text-neutral-600">Note: {fam.note}</span>}
                            </span>
                            <span className="text-sm tabular-nums">{period ? `${fmt(sum(famRows))} t CO₂e` : ""}</span>
                          </summary>
                          <ul className="divide-y divide-neutral-200 border-l-4 border-t border-brand-200 border-t-neutral-200">{famRows.map(renderItem)}</ul>
                        </details>
                      </section>
                    ))}
                    {ungrouped.length > 0 && (
                      <section data-scope3-family="" className="border-t border-neutral-200">
                        {fams.length > 0 && (
                          <div className="flex items-center gap-3 bg-neutral-50 px-5 py-2">
                            {canEdit && <SectionCheckbox itemIds={ungrouped.map((r) => r.it.id)} label={`Markér alle varer uden varekategori i ${ws?.name ?? "afsnittet"}`} />}
                            <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">Uden varekategori</p>
                          </div>
                        )}
                        <ul className="divide-y divide-neutral-200">{ungrouped.map(renderItem)}</ul>
                      </section>
                    )}
                  </details>
                ))}
              </>
            )}
            {rows.length > 0 && period && (
              <p className="border-t border-neutral-200 px-5 py-3 text-right text-sm font-semibold tabular-nums">
                I alt {period.year}: {fmt(total)} t CO₂e
              </p>
            )}
            {canEdit && (
              <details className="group border-t border-neutral-200 bg-neutral-50/50" open={rows.length === 0}>
                <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-semibold text-brand-700 hover:bg-neutral-50 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden="true" className="inline-flex size-5 items-center justify-center rounded-full border border-brand-500 text-xs leading-none transition-transform group-open:rotate-45">
                    +
                  </span>
                  Tilføj vare
                </summary>
                <div className="px-5 pb-4">
                  {groups.length === 0 && (
                    <p className="mb-3 text-xs text-neutral-500">
                      Tip: opret varegrupper på <Link href={`${base}${q}`} className="underline underline-offset-2">oversigten</Link>, så rapporten viser grupper som fx “Emballage”.
                    </p>
                  )}
                  <ItemForm orgId={orgId} supplierId={supplierId} groups={groups} workspaces={wsOptions} />
                </div>
              </details>
            )}
            {canEdit && period && (
              <details className="group border-t border-neutral-200 bg-neutral-50/50">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-semibold text-brand-700 hover:bg-neutral-50 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden="true" className="inline-flex size-5 items-center justify-center rounded-full border border-brand-500 text-xs leading-none transition-transform group-open:rotate-45">
                    +
                  </span>
                  Importér varer fra Excel
                </summary>
                <div className="px-5 pb-4">
                  <Scope3ItemImport
                    orgId={orgId}
                    supplierId={supplierId}
                    periodId={period.id}
                    year={period.year}
                    workspaces={workspaces.map((w) => ({ id: w.id, name: w.name, items: items.filter((i) => i.workspaceId === w.id).map((i) => ({ id: i.id, name: i.name })) }))}
                    groups={groups.map((g) => ({ name: g.name }))}
                    factorSources={factorSources}
                  />
                </div>
              </details>
            )}
          </Card>
        </div>

        <aside className="space-y-6">
          {period && (
            <Card>
              <CardHeader title={`Kontakt ${period.year}`} />
              <ActionForm action={saveScope3Contact} className="space-y-3 px-5 py-4">
                <input type="hidden" name="orgId" value={orgId} />
                <input type="hidden" name="supplierId" value={supplierId} />
                <input type="hidden" name="periodId" value={period.id} />
                <div>
                  <Label htmlFor="contact-status">Status</Label>
                  <Select id="contact-status" name="status" defaultValue={status} disabled={!canEdit} className="mt-1">
                    {SCOPE3_CONTACT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {SCOPE3_CONTACT_LABELS[s]}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="contact-date">Kontaktet den</Label>
                  <Input id="contact-date" name="contactedAt" type="date" defaultValue={isoDate(contact?.contactedAt)} disabled={!canEdit} className="mt-1" />
                  <FieldError name="contactedAt" />
                </div>
                <div>
                  <Label htmlFor="contact-note">Note</Label>
                  <Textarea id="contact-note" name="note" rows={3} defaultValue={contact?.note ?? ""} disabled={!canEdit} className="mt-1" placeholder="fx Rykket 12/3, lovet data i april" />
                </div>
                {canEdit && <SubmitButton>Gem status</SubmitButton>}
              </ActionForm>
            </Card>
          )}

          {period && (
            <Card>
              <CardHeader title={`Dokumenter ${period.year}`} />
              <Scope3Documents
                orgId={orgId}
                supplierId={supplierId}
                periodId={period.id}
                canEdit={canEdit}
                documents={documents.map((d) => ({ id: d.id, filename: d.filename, size: d.size, createdAt: d.createdAt.toISOString(), uploadedBy: d.uploadedBy?.name ?? d.uploadedBy?.email ?? null }))}
              />
            </Card>
          )}

          <Card>
            <CardHeader title="Stamdata" />
            {canEdit ? (
              <div className="space-y-4 px-5 py-4">
                <SupplierForm orgId={orgId} companyId={companyId} supplier={supplier} compact />
                <ActionForm action={archiveScope3Supplier} confirm={`Arkivér ${supplier.name}? Leverandørens varer tælles så ikke længere med.`}>
                  <input type="hidden" name="orgId" value={orgId} />
                  <input type="hidden" name="id" value={supplier.id} />
                  <SubmitButton variant="danger" pendingText="Arkiverer…">
                    Arkivér leverandør
                  </SubmitButton>
                </ActionForm>
              </div>
            ) : (
              <dl className="space-y-2 px-5 py-4 text-sm">
                {([["CVR", supplier.cvr], ["Land", supplier.country], ["Kontaktperson", supplier.contactPerson], ["E-mail", supplier.email], ["Telefon", supplier.phone], ["Note", supplier.note]] as const).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-neutral-500">{k}</dt>
                    <dd>{v || "–"}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}
