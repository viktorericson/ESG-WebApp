import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { FactorPicker } from "@/components/pcf/factor-picker";
import { AddSection, CompanyPicker, DeleteButton, PcfForm, PcfRow, type FieldDef } from "@/components/pcf/masterdata-ui";
import { Badge, Card, CardHeader, cx, EmptyState, PageHeader } from "@/components/ui";
import { deletePcfCustomFactor, removePcfFactorAssignment, savePcfCustomFactor, type PcfLine } from "@/lib/actions/pcf-factors";
import { db } from "@/lib/db";
import { getVisibleCompanies } from "@/lib/org-data";
import { requirePcfAccess } from "@/lib/pcf/access";
import { pcfSelection } from "@/lib/pcf/selection";
import { FACTOR_KIND_SHORT, formatFactor, SOURCE_SEARCH_HINT, viewAssignment, type FactorView } from "@/lib/pcf/factors";
import { isActive, PCF_SOURCE_LABELS } from "@/lib/pcf/masterdata";
import { PCF_STEPS } from "@/lib/pcf/steps";
import type { PcfSource } from "@/generated/prisma/enums";

const TABS = [
  { key: "lines", label: "Linjer" },
  { key: "custom", label: "Egne faktorer" },
] as const;

const factorInclude = { kkFactor: true, br18Factor: true, bcdFactor: true, customFactor: true } as const;

type Line = {
  key: string;
  line: PcfLine;
  path: string[];
  source: PcfSource;
  active: boolean;
  factors: { id: string; view: FactorView | null }[];
};

export default async function PcfFactors({ params, searchParams }: PageProps<"/org/[orgId]/pcf/factors">) {
  const { orgId } = await params;
  const sp = await searchParams;
  const { access } = await requirePcfAccess(orgId);
  const companies = await getVisibleCompanies(orgId, access);
  const step = PCF_STEPS.find((s) => s.slug === "factors")!;
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "lines";
  const { year, companyId } = await pcfSelection(sp);
  const company = companies.find((c) => c.id === companyId) ?? companies[0];
  const base = `/org/${orgId}/pcf/factors`;
  const today = new Date();

  const versions = await db.pcfLibraryVersion.findMany({ where: { isCurrent: true }, orderBy: { library: "asc" } });

  const header = (
    <>
      <PageHeader
        title={step.title}
        description={step.detail}
        action={tab === "lines" && companies.length > 1 && company && <CompanyPicker companies={companies.map((c) => ({ id: c.id, name: c.name }))} value={company.id} baseHref={`${base}?tab=lines`} />}
      />
      <nav aria-label="CO2-faktorer" className="mb-6 flex flex-wrap items-center gap-1.5">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`${base}?tab=${t.key}${company ? `&company=${company.id}` : ""}`}
            aria-current={t.key === tab ? "page" : undefined}
            className={cx(
              "rounded-full border px-3 py-1 text-sm font-medium",
              t.key === tab ? "border-brand-600 bg-brand-600 text-white" : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50",
            )}
          >
            {t.label}
          </Link>
        ))}
        <span className="ml-auto text-xs text-neutral-500">
          Biblioteker: {versions.length ? versions.map((v) => `${FACTOR_KIND_SHORT[v.library]} ${v.version}`).join(" · ") : "ingen importeret"}
        </span>
      </nav>
    </>
  );

  if (tab === "custom") return <>{header}<CustomFactors orgId={orgId} canEdit={access.managesAnyCompany} /></>;

  if (!company) {
    return (
      <>
        {header}
        <Card>
          <EmptyState>Du har ikke adgang til nogen selskaber.</EmptyState>
        </Card>
      </>
    );
  }
  const canEdit = access.canEditCompany(company.id);

  const sites = await db.pcfSite.findMany({
    where: { companyId: company.id },
    orderBy: { name: "asc" },
    include: {
      sources: { orderBy: { source: "asc" }, include: { factors: { include: factorInclude, orderBy: { createdAt: "asc" } } } },
      inventories: {
        orderBy: { name: "asc" },
        include: {
          sources: { orderBy: { source: "asc" }, include: { factors: { include: factorInclude, orderBy: { createdAt: "asc" } } } },
          components: { orderBy: { name: "asc" }, include: { factors: { include: factorInclude, orderBy: { createdAt: "asc" } } } },
        },
      },
    },
  });

  // Linjerne som i Qlik: Site | Inventory | Component | GHG source
  const lines: Line[] = [];
  for (const s of sites) {
    for (const a of s.sources) {
      lines.push({ key: a.id, line: { sourceAssignmentId: a.id }, path: [s.name], source: a.source, active: isActive(a, today), factors: a.factors.map((f) => ({ id: f.id, view: viewAssignment(f) })) });
    }
    for (const i of s.inventories) {
      for (const a of i.sources) {
        lines.push({ key: a.id, line: { sourceAssignmentId: a.id }, path: [s.name, i.name], source: a.source, active: isActive(a, today), factors: a.factors.map((f) => ({ id: f.id, view: viewAssignment(f) })) });
      }
      for (const c of i.components) {
        for (const src of c.sources) {
          lines.push({
            key: `${c.id}-${src}`,
            line: { componentId: c.id, source: src },
            path: [s.name, i.name, c.kind === "PACKAGING" ? `${c.name} (emballage)` : c.name],
            source: src,
            active: isActive(c, today),
            factors: c.factors.filter((f) => f.componentSource === src).map((f) => ({ id: f.id, view: viewAssignment(f) })),
          });
        }
      }
    }
  }
  const missing = lines.filter((l) => l.active && l.factors.length === 0).length;

  return (
    <>
      {header}
      {versions.length === 0 && (
        <p className="mb-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">Der er ikke importeret nogen faktorbiblioteker endnu. Platform-admin importerer dem under Admin → PCF-faktorer. Egne faktorer kan bruges i mellemtiden.</p>
      )}
      <Card>
        <CardHeader
          title="Lokationer, underlokationer, komponenter og kilder"
          description={
            lines.length === 0 ? undefined : missing === 0 ? (
              "Alle aktive linjer har mindst én faktor."
            ) : (
              <span className="text-amber-800">
                {missing} af {lines.filter((l) => l.active).length} aktive linjer mangler en faktor.
              </span>
            )
          }
        />
        {lines.length === 0 ? (
          <EmptyState>
            Ingen linjer endnu. Opret kilder og komponenter under{" "}
            <Link href={`/org/${orgId}/pcf/masterdata?company=${company.id}&tab=sources`} className="font-medium text-brand-700 hover:underline">
              Stamdata
            </Link>
            .
          </EmptyState>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {lines.map((l) => {
              const label = [...l.path, PCF_SOURCE_LABELS[l.source]].join(" | ");
              return (
                <li key={l.key} className={cx("flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-3", !l.active && "opacity-60")}>
                  <div className="min-w-0 flex-1 basis-64">
                    <p className="text-sm">
                      <span className="text-neutral-600">{l.path.join(" | ")} | </span>
                      <span className="font-medium">{PCF_SOURCE_LABELS[l.source]}</span>
                    </p>
                    {!l.active && <p className="text-xs text-neutral-500">Ikke aktiv i dag</p>}
                  </div>
                  <div className="flex min-w-0 flex-[2] basis-80 flex-wrap items-center gap-2">
                    {l.factors.length === 0 && l.active && <Badge tone="amber">Mangler faktor</Badge>}
                    {l.factors.map((f) =>
                      f.view ? (
                        <span key={f.id} className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-neutral-200 bg-neutral-50 py-1 pl-2 pr-1 text-xs">
                          <span className="rounded bg-white px-1 font-semibold text-neutral-600 ring-1 ring-neutral-200">{FACTOR_KIND_SHORT[f.view.kind]}</span>
                          <span className="truncate" title={`${f.view.title} – ${f.view.subtitle}`}>
                            {f.view.title}
                            {f.view.country && f.view.country !== "Danmark" ? ` (${f.view.country})` : ""}
                          </span>
                          <span className="whitespace-nowrap tabular-nums text-neutral-600">
                            {formatFactor(f.view.total)} kg/{f.view.unit}
                          </span>
                          {canEdit && (
                            <ActionForm action={removePcfFactorAssignment}>
                              <input type="hidden" name="orgId" value={orgId} />
                              <input type="hidden" name="id" value={f.id} />
                              <button type="submit" aria-label={`Fjern ${f.view.title}`} title="Fjern" className="rounded px-1 text-neutral-400 hover:bg-neutral-200 hover:text-red-700">
                                ×
                              </button>
                            </ActionForm>
                          )}
                        </span>
                      ) : null,
                    )}
                    <FactorPicker orgId={orgId} line={l.line} lineLabel={label} hint={SOURCE_SEARCH_HINT[l.source]} year={year} disabled={!canEdit} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

async function CustomFactors({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const factors = await db.pcfCustomFactor.findMany({ where: { organizationId: orgId }, orderBy: { name: "asc" }, include: { _count: { select: { assignments: true } } } });
  const hidden = { orgId };
  const fields = (f?: (typeof factors)[number]): FieldDef[] => [
    { name: "name", label: "Navn", type: "text", required: true, defaultValue: f?.name, placeholder: "fx Deponeret affald (leverandørdata)" },
    { name: "unit", label: "Enhed", type: "text", required: true, defaultValue: f?.unit, suggestions: ["kg", "ton", "kWh", "MWh", "GJ", "L", "m3", "km", "tkm", "stk"] },
    { name: "category", label: "Kategori", type: "text", defaultValue: f?.category ?? "" },
    { name: "scope1", label: "Scope 1 (kg CO2e pr. enhed)", type: "text", defaultValue: f ? String(f.scope1) : "", placeholder: "0" },
    { name: "scope2", label: "Scope 2 (kg CO2e pr. enhed)", type: "text", defaultValue: f ? String(f.scope2) : "", placeholder: "0" },
    { name: "scope3", label: "Scope 3 (kg CO2e pr. enhed)", type: "text", defaultValue: f ? String(f.scope3) : "", placeholder: "0" },
    { name: "country", label: "Land", type: "text", defaultValue: f?.country ?? "" },
    { name: "source", label: "Kilde / dokumentation", type: "textarea", defaultValue: f?.source ?? "", placeholder: "fx EPD fra leverandør, nr. og år" },
  ];
  const grid = "grid-cols-[minmax(0,1.6fr)_minmax(0,0.6fr)_minmax(0,1.6fr)_minmax(0,0.6fr)_2rem]";

  return (
    <Card>
      <CardHeader
        title="Egne faktorer"
        description="Koncernens egne emissionsfaktorer, fx fra en leverandørs EPD (Qlik: Non-standard CO2 equivalents). Værdierne angives i kg CO2e pr. enhed. Fælles for alle selskaber i koncernen."
      />
      {factors.length === 0 ? (
        <EmptyState>Ingen egne faktorer endnu.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <div className="min-w-[640px]">
            <div className={cx("grid gap-x-3 border-b border-neutral-200 px-5 py-2 text-xs font-medium text-neutral-500", grid)}>
              <div>Navn</div>
              <div>Enhed</div>
              <div>kg CO2e pr. enhed (S1 · S2 · S3)</div>
              <div>Brugt</div>
              <div />
            </div>
            <ul className="divide-y divide-neutral-100">
              {factors.map((f) => (
                <PcfRow
                  key={f.id}
                  grid={grid}
                  cells={[
                    <span key="n">
                      <span className="font-medium">{f.name}</span>
                      {f.category && <span className="block text-xs text-neutral-500">{f.category}</span>}
                    </span>,
                    f.unit,
                    <span key="v" className="tabular-nums">
                      {formatFactor(f.scope1)} · {formatFactor(f.scope2)} · {formatFactor(f.scope3)}
                    </span>,
                    <span key="u" className="tabular-nums">{f._count.assignments}</span>,
                  ]}
                  editLabel={`Ret ${f.name}`}
                  editor={
                    canEdit && (
                      <>
                        <PcfForm action={savePcfCustomFactor} fields={fields(f)} hidden={{ ...hidden, id: f.id }} submitLabel="Gem faktor" />
                        {f._count.assignments === 0 && <DeleteButton action={deletePcfCustomFactor} hidden={{ ...hidden, id: f.id }} confirm={`Slet "${f.name}"?`} />}
                      </>
                    )
                  }
                />
              ))}
            </ul>
          </div>
        </div>
      )}
      {canEdit && (
        <AddSection label="Tilføj egen faktor" defaultOpen={factors.length === 0}>
          <PcfForm action={savePcfCustomFactor} fields={fields()} hidden={hidden} submitLabel="Opret faktor" resetOnSuccess />
        </AddSection>
      )}
    </Card>
  );
}
