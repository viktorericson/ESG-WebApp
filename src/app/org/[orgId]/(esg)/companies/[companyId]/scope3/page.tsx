import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { EditableRow } from "@/components/editable-row";
import { PeriodSwitcher } from "@/components/module-list";
import { GroupForm, SupplierForm } from "@/components/scope3/forms";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { deleteScope3Group } from "@/lib/actions/scope3";
import { categoryLabel } from "@/lib/calc/scope3";
import { db } from "@/lib/db";
import { deny } from "@/lib/auth";
import { getPeriods, pickPeriod } from "@/lib/periods";
import { scope3CompanyAccess } from "@/lib/scope3/access";
import { scope3ItemGroups, scope3SupplierOverview } from "@/lib/scope3/data";
import { SCOPE3_CONTACT_LABELS, SCOPE3_CONTACT_STATUSES, SCOPE3_CONTACT_TONES } from "@/lib/scope3/labels";

export const metadata = { title: "Scope 3: leverandører" };

const fmt = (n: number, d = 2) => new Intl.NumberFormat("da-DK", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
const dateFmt = new Intl.DateTimeFormat("da-DK", { dateStyle: "medium" });

export default async function Scope3Page({ params, searchParams }: PageProps<"/org/[orgId]/companies/[companyId]/scope3">) {
  const { orgId, companyId } = await params;
  const { period: periodParam } = await searchParams;
  const ctx = await scope3CompanyAccess(orgId, companyId);
  if (!ctx) deny();
  const { company, canEdit, access } = ctx;

  const periods = await getPeriods(orgId);
  const period = pickPeriod(periods, periodParam);
  const base = `/org/${orgId}/companies/${companyId}`;
  const q = period ? `?period=${period.id}` : "";

  const [groups, suppliers, itemGroups, module] = await Promise.all([
    db.scope3Group.findMany({
      where: { organizationId: orgId },
      orderBy: [{ category: "asc" }, { name: "asc" }],
      include: { _count: { select: { items: { where: { archivedAt: null } } } } },
    }),
    period ? scope3SupplierOverview(period.id, companyId) : Promise.resolve([]),
    period ? scope3ItemGroups(period.id, companyId) : Promise.resolve(null),
    period ? db.moduleData.findFirst({ where: { periodId: period.id, companyId, moduleKey: "company.scope3", locationId: null }, select: { answers: true } }) : Promise.resolve(null),
  ]);
  const included = (module?.answers as Record<string, unknown> | undefined)?.includeScope3 === "yes";
  const total = itemGroups?.groups.reduce((s, g) => s + g.tCO2e, 0) ?? 0;
  const counts = Object.fromEntries(SCOPE3_CONTACT_STATUSES.map((s) => [s, suppliers.filter((x) => x.status === s).length]));

  return (
    <>
      <Link href={`${base}${q}`} className="text-sm text-neutral-600 hover:text-neutral-900">
        ← {company.name}
      </Link>
      <PageHeader
        title={`Scope 3: leverandører og varer${period ? ` ${period.year}` : ""}`}
        description="Hold styr på hvilke leverandører der er kontaktet, gem deres dokumenter, og beregn udledningen fra de indkøbte varer. Rapporten viser udledningen pr. varegruppe."
        action={period && <PeriodSwitcher periods={periods} current={period.id} hrefFor={(id) => `${base}/scope3?period=${id}`} />}
      />

      {!period ? (
        <Card>
          <EmptyState>Der er ikke oprettet et rapporteringsår endnu.</EmptyState>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-6">
            {!included && (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Varerne tælles først med i nøgletal og rapport, når selskabet opgør scope 3 i{" "}
                <Link href={`${base}/modules/company.scope3${q}`} className="font-medium underline underline-offset-2">
                  modul 11 (Scope 3)
                </Link>
                .
              </p>
            )}

            <Card>
              <CardHeader title={`Udledning pr. gruppe ${period.year}`} description="Sådan vises leverandørernes varer i rapporten: samlet pr. gruppe, ikke pr. vare." />
              {!itemGroups || itemGroups.groups.length === 0 ? (
                <EmptyState>Ingen varer med mængde og faktor i {period.year} endnu.</EmptyState>
              ) : (
                <table className="w-full text-sm">
                  <thead className="border-b border-neutral-200 text-left text-neutral-600">
                    <tr>
                      <th className="px-5 py-2 font-medium">Gruppe</th>
                      <th className="px-5 py-2 font-medium">Scope 3-kategori</th>
                      <th className="px-5 py-2 text-right font-medium">Varer</th>
                      <th className="px-5 py-2 text-right font-medium">t CO₂e</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {itemGroups.groups.map((g) => (
                      <tr key={g.groupId ?? "none"}>
                        <td className="px-5 py-2 font-medium">{g.name}</td>
                        <td className="px-5 py-2 text-neutral-600">{categoryLabel(g.category)}</td>
                        <td className="px-5 py-2 text-right tabular-nums">{g.items}</td>
                        <td className="px-5 py-2 text-right tabular-nums">{fmt(g.tCO2e)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-neutral-200 font-semibold">
                    <tr>
                      <td className="px-5 py-2" colSpan={3}>
                        I alt
                      </td>
                      <td className="px-5 py-2 text-right tabular-nums">{fmt(total)}</td>
                    </tr>
                  </tfoot>
                </table>
              )}
              {itemGroups && itemGroups.issues.length > 0 && (
                <ul className="space-y-1 border-t border-neutral-200 bg-amber-50/50 px-5 py-3 text-xs text-amber-900">
                  {itemGroups.issues.map((i) => (
                    <li key={i.message}>! {i.message.replace(/^Scope 3: /, "")}</li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader title="Leverandører" description={`Status, dokumenter og varer for ${period.year}. Åbn en leverandør for at registrere varer og mængder.`} />
              {suppliers.length === 0 ? (
                <EmptyState>Ingen leverandører endnu.</EmptyState>
              ) : (
                <ul className="divide-y divide-neutral-100">
                  {suppliers.map((s) => {
                    const tone = SCOPE3_CONTACT_TONES[s.status];
                    return (
                      <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <Link href={`${base}/scope3/suppliers/${s.id}${q}`} className="font-medium text-neutral-900 hover:text-brand-700 hover:underline">
                              {s.name}
                            </Link>
                            <Badge tone={tone.tone} icon={tone.icon}>
                              {SCOPE3_CONTACT_LABELS[s.status]}
                            </Badge>
                            {s.missingFactor > 0 && (
                              <Badge tone="amber" icon="!">
                                {s.missingFactor} vare{s.missingFactor > 1 ? "r" : ""} uden faktor
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-neutral-500">
                            {s.items} vare{s.items === 1 ? "" : "r"} ({s.withQuantity} med mængde i {period.year}) · {s.documents} dokument{s.documents === 1 ? "" : "er"}
                            {s.contactedAt ? ` · kontaktet ${dateFmt.format(s.contactedAt)}` : ""}
                            {s.contactPerson ? ` · ${s.contactPerson}` : ""}
                          </p>
                        </div>
                        <span className="text-sm tabular-nums text-neutral-700">{fmt(s.tCO2e)} t CO₂e</span>
                        <Link href={`${base}/scope3/suppliers/${s.id}${q}`} className="rounded-md px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50">
                          Åbn →
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              {canEdit && (
                <details className="group border-t border-neutral-200 bg-neutral-50/50" open={suppliers.length === 0}>
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-semibold text-brand-700 hover:bg-neutral-50 [&::-webkit-details-marker]:hidden">
                    <span aria-hidden="true" className="inline-flex size-5 items-center justify-center rounded-full border border-brand-500 text-xs leading-none transition-transform group-open:rotate-45">
                      +
                    </span>
                    Tilføj leverandør
                  </summary>
                  <div className="px-5 pb-4">
                    <SupplierForm orgId={orgId} companyId={companyId} />
                  </div>
                </details>
              )}
            </Card>
          </div>

          <aside className="space-y-6">
            <Card>
              <CardHeader title={`Kontakt ${period.year}`} />
              <dl className="divide-y divide-neutral-100 text-sm">
                {SCOPE3_CONTACT_STATUSES.map((s) => (
                  <div key={s} className="flex items-center justify-between px-5 py-2">
                    <dt>
                      <Badge tone={SCOPE3_CONTACT_TONES[s].tone} icon={SCOPE3_CONTACT_TONES[s].icon}>
                        {SCOPE3_CONTACT_LABELS[s]}
                      </Badge>
                    </dt>
                    <dd className="tabular-nums">{counts[s]}</dd>
                  </div>
                ))}
              </dl>
            </Card>

            <Card>
              <CardHeader title="Varegrupper" description="Fælles for hele koncernen, så samme gruppe samles på tværs af selskaber i rapporten." />
              {groups.length === 0 ? (
                <EmptyState>Ingen grupper endnu.</EmptyState>
              ) : (
                <ul className="divide-y divide-neutral-100">
                  {groups.map((g) => (
                    <li key={g.id} className="px-5 py-2.5">
                      <EditableRow
                        editLabel={`Redigér gruppen ${g.name}`}
                        editor={
                          access.managesAnyCompany && (
                            <div className="space-y-3 rounded-md bg-neutral-50 p-3">
                              <GroupForm orgId={orgId} group={g} />
                              <ActionForm action={deleteScope3Group} confirm={`Slet gruppen "${g.name}"?`}>
                                <input type="hidden" name="orgId" value={orgId} />
                                <input type="hidden" name="id" value={g.id} />
                                <SubmitButton variant="danger" pendingText="Sletter…">
                                  Slet gruppe
                                </SubmitButton>
                              </ActionForm>
                            </div>
                          )
                        }
                      >
                        <div className="min-w-0 flex-1 text-sm">
                          <p className="font-medium">{g.name}</p>
                          <p className="text-xs text-neutral-500">
                            Kat. {g.category} · {g._count.items} vare{g._count.items === 1 ? "" : "r"}
                            {g.description ? ` · ${g.description}` : ""}
                          </p>
                        </div>
                      </EditableRow>
                    </li>
                  ))}
                </ul>
              )}
              {access.managesAnyCompany && (
                <details className="group border-t border-neutral-200 bg-neutral-50/50" open={groups.length === 0}>
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-semibold text-brand-700 hover:bg-neutral-50 [&::-webkit-details-marker]:hidden">
                    <span aria-hidden="true" className="inline-flex size-5 items-center justify-center rounded-full border border-brand-500 text-xs leading-none transition-transform group-open:rotate-45">
                      +
                    </span>
                    Ny gruppe
                  </summary>
                  <div className="px-5 pb-4">
                    <GroupForm orgId={orgId} />
                  </div>
                </details>
              )}
            </Card>
          </aside>
        </div>
      )}
    </>
  );
}
