import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { IncludeToggle, LineNote } from "@/components/pcf/build-pcf";
import { FactorPicker } from "@/components/pcf/factor-picker";
import { FlowEditor } from "@/components/pcf/flow-editor";
import { Badge, Card, CardHeader, cx, EmptyState, PageHeader } from "@/components/ui";
import { removePcfFactorAssignment } from "@/lib/actions/pcf-factors";
import { copyPcfFlow } from "@/lib/actions/pcf-flow";
import { db } from "@/lib/db";
import { requirePcfAccess } from "@/lib/pcf/access";
import { FACTOR_KIND_SHORT, formatFactor, SOURCE_SEARCH_HINT, viewAssignment, type FactorView } from "@/lib/pcf/factors";
import { deriveLines, type DerivedLine } from "@/lib/pcf/flow";
import { loadCatalog, loadFlow, openFlow } from "@/lib/pcf/flow-server";
import { PCF_SOURCE_LABELS } from "@/lib/pcf/masterdata";

const factorInclude = { kkFactor: true, br18Factor: true, bcdFactor: true, customFactor: true } as const;

export default async function PcfProductFlow({ params, searchParams }: PageProps<"/org/[orgId]/pcf/products/[productId]">) {
  const { orgId, productId } = await params;
  const sp = await searchParams;
  const { access } = await requirePcfAccess(orgId);
  const year = Number(sp.year) >= 2000 && Number(sp.year) <= 2100 ? Number(sp.year) : new Date().getFullYear();
  const opened = await openFlow(orgId, access, productId, year);
  if (!opened) notFound();
  const { product } = opened;
  const canEdit = access.canEditCompany(product.companyId);
  const back = `/org/${orgId}/pcf/products?company=${product.companyId}&year=${year}`;

  const header = (
    <>
      <Link href={back} className="text-sm text-neutral-600 hover:text-neutral-900">
        ← Produkter {year}
      </Link>
      <PageHeader title={`${product.name} · ${year}`} description="Procesflow fra komponenter til færdigt produkt. Ændringer gemmes automatisk." />
    </>
  );

  if (!opened.flow) {
    return (
      <>
        {header}
        <Card>
          <EmptyState>Der er intet procesflow for {year} endnu.</EmptyState>
        </Card>
      </>
    );
  }
  const flowId = opened.flow.id;
  const [{ nodes, edges }, catalog] = await Promise.all([loadFlow(flowId), loadCatalog(product.companyId, year)]);
  const lines = deriveLines(nodes, edges, catalog);

  // Linjernes medtag/note og faktorer
  const [flowLines, sourceFactors, componentFactors, otherYears] = await Promise.all([
    db.pcfFlowLine.findMany({ where: { flowId }, include: { factors: { include: factorInclude, orderBy: { createdAt: "asc" } } } }),
    db.pcfFactorAssignment.findMany({ where: { sourceAssignmentId: { in: lines.flatMap((l) => ("sourceAssignmentId" in l.ref ? [l.ref.sourceAssignmentId] : [])) } }, include: factorInclude }),
    db.pcfFactorAssignment.findMany({ where: { componentId: { in: lines.flatMap((l) => ("componentId" in l.ref ? [l.ref.componentId] : [])) } }, include: factorInclude }),
    nodes.length === 0 ? db.pcfFlow.findMany({ where: { productId, year: { not: year }, nodes: { some: {} } }, select: { year: true }, orderBy: { year: "desc" } }) : Promise.resolve([]),
  ]);
  const flowLineByKey = new Map(flowLines.map((l) => [l.key, l]));

  const factorsFor = (l: DerivedLine): { id: string; view: FactorView | null }[] => {
    const r = l.ref;
    const list =
      "flowLineKey" in r
        ? (flowLineByKey.get(r.flowLineKey)?.factors ?? [])
        : "sourceAssignmentId" in r
          ? sourceFactors.filter((f) => f.sourceAssignmentId === r.sourceAssignmentId)
          : componentFactors.filter((f) => f.componentId === r.componentId && f.componentSource === r.source);
    return list.map((f) => ({ id: f.id, view: viewAssignment(f) }));
  };

  const included = lines.filter((l) => flowLineByKey.get(l.key)?.include !== false);
  const missing = included.filter((l) => factorsFor(l).length === 0).length;
  const transport = lines.filter((l) => l.automatic);

  return (
    <>
      {header}

      {nodes.length === 0 && otherYears.length > 0 && canEdit && (
        <ActionForm action={copyPcfFlow} className="mb-4 flex flex-wrap items-center gap-3 rounded-md bg-brand-50 px-4 py-3 text-sm">
          <input type="hidden" name="orgId" value={orgId} />
          <input type="hidden" name="flowId" value={flowId} />
          <input type="hidden" name="fromYear" value={otherYears[0].year} />
          <span>Produktet har et procesflow for {otherYears[0].year}. Vil du starte med en kopi af det?</span>
          <SubmitButton variant="secondary" pendingText="Kopierer…">
            Kopiér flowet fra {otherYears[0].year}
          </SubmitButton>
        </ActionForm>
      )}

      {catalog.inventories.size === 0 ? (
        <Card>
          <EmptyState>
            Selskabet har ingen underlokationer i {year}. Opret dem under{" "}
            <Link href={`/org/${orgId}/pcf/masterdata?company=${product.companyId}&tab=inventories`} className="font-medium text-brand-700 hover:underline">
              Stamdata
            </Link>
            .
          </EmptyState>
        </Card>
      ) : (
        <FlowEditor
          // Ny nøgle efter en kopi, så editoren starter forfra med de kopierede elementer
          key={typeof sp.copied === "string" ? sp.copied : "flow"}
          orgId={orgId}
          flowId={flowId}
          catalog={{ sites: [...catalog.sites.values()], inventories: [...catalog.inventories.values()], components: [...catalog.components.values()] }}
          initialNodes={nodes}
          initialEdges={edges}
          canEdit={canEdit}
        />
      )}

      {transport.length > 0 && (
        <Card className="mt-6">
          <CardHeader title="Fundet transport" description="Transport mellem underlokationer, fundet ud fra flowet (Qlik: Identified transport). Vælg en faktor for hver, fx brændstof til truck eller el til transportbånd." />
          <ul className="divide-y divide-neutral-100">
            {transport.map((l) => {
              const fl = flowLineByKey.get(l.key);
              return (
                <li key={l.key} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-3">
                  <div className="min-w-0 flex-1 basis-64 text-sm">
                    <p>
                      <span className="text-neutral-600">{l.path.join(" | ")} | </span>
                      <span className="font-medium">{PCF_SOURCE_LABELS[l.source]}</span>
                    </p>
                    <p className="text-xs text-neutral-500">{l.detail}</p>
                  </div>
                  <div className="flex min-w-0 flex-[2] basis-80 flex-wrap items-center gap-2">
                    <FactorChips orgId={orgId} factors={factorsFor(l)} canEdit={canEdit} />
                    {fl && <FactorPicker orgId={orgId} line={{ flowLineId: fl.id }} lineLabel={`${l.path.join(" | ")} | ${PCF_SOURCE_LABELS[l.source]} (${l.detail})`} hint={SOURCE_SEARCH_HINT.TRANSPORT_INTERNAL} year={year} disabled={!canEdit} />}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <Card className="mt-6">
        <CardHeader
          title="PCF-linjer"
          description={
            lines.length === 0 ? (
              "Linjerne kommer, når flowet har et procestrin."
            ) : (
              <>
                {included.length} af {lines.length} linjer medtages
                {missing > 0 && <span className="text-amber-800"> · {missing} mangler en faktor</span>}. Faktorer på kilder og komponenter vælges under{" "}
                <Link href={`/org/${orgId}/pcf/factors?company=${product.companyId}`} className="text-brand-700 hover:underline">
                  CO2-faktorer
                </Link>
                .
              </>
            )
          }
        />
        {lines.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-neutral-200 text-left text-xs text-neutral-500">
                <tr>
                  <th className="w-16 px-5 py-2 font-medium">Medtag</th>
                  <th className="px-3 py-2 font-medium">Linje</th>
                  <th className="px-3 py-2 font-medium">Faktor</th>
                  <th className="w-1/4 px-5 py-2 font-medium">Note</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const fl = flowLineByKey.get(l.key);
                  const on = fl?.include !== false;
                  const factors = factorsFor(l);
                  const label = `${l.path.join(" | ")} | ${PCF_SOURCE_LABELS[l.source]}`;
                  return (
                    <tr key={l.key} className={cx("border-b border-neutral-100 align-top last:border-0", !on && "text-neutral-400")}>
                      <td className="px-5 py-2.5">
                        <IncludeToggle orgId={orgId} flowId={flowId} lineKey={l.key} include={on} disabled={!canEdit || !fl} label={label} />
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={on ? "text-neutral-600" : undefined}>{l.path.join(" | ")} | </span>
                        <span className="font-medium">{PCF_SOURCE_LABELS[l.source]}</span>
                        {l.detail && <span className="block text-xs text-neutral-500">{l.detail}</span>}
                      </td>
                      <td className="px-3 py-2.5">
                        {factors.length === 0 ? (
                          on ? <Badge tone="amber">Mangler faktor</Badge> : <span>–</span>
                        ) : (
                          <span className="flex flex-wrap gap-1">
                            {factors.map((f) =>
                              f.view ? (
                                <span key={f.id} className="rounded bg-neutral-100 px-1.5 py-0.5 text-xs">
                                  {FACTOR_KIND_SHORT[f.view.kind]} · {f.view.title} · {formatFactor(f.view.total)} kg/{f.view.unit}
                                </span>
                              ) : null,
                            )}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-1.5">{fl && <LineNote orgId={orgId} flowId={flowId} lineKey={l.key} note={fl.note ?? ""} disabled={!canEdit} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function FactorChips({ orgId, factors, canEdit }: { orgId: string; factors: { id: string; view: FactorView | null }[]; canEdit: boolean }) {
  if (factors.length === 0) return <Badge tone="amber">Mangler faktor</Badge>;
  return factors.map((f) =>
    f.view ? (
      <span key={f.id} className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-neutral-200 bg-neutral-50 py-1 pl-2 pr-1 text-xs">
        <span className="rounded bg-white px-1 font-semibold text-neutral-600 ring-1 ring-neutral-200">{FACTOR_KIND_SHORT[f.view.kind]}</span>
        <span className="truncate">{f.view.title}</span>
        <span className="whitespace-nowrap tabular-nums text-neutral-600">
          {formatFactor(f.view.total)} kg/{f.view.unit}
        </span>
        {canEdit && (
          <ActionForm action={removePcfFactorAssignment}>
            <input type="hidden" name="orgId" value={orgId} />
            <input type="hidden" name="id" value={f.id} />
            <button type="submit" aria-label={`Fjern ${f.view.title}`} className="rounded px-1 text-neutral-400 hover:bg-neutral-200 hover:text-red-700">
              ×
            </button>
          </ActionForm>
        )}
      </span>
    ) : null,
  );
}
