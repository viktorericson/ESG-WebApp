import Link from "next/link";
import { notFound } from "next/navigation";
import { LineValueEditor } from "@/components/pcf/line-value-editor";
import { AddSection, DeleteButton, PcfForm, PcfRow, type FieldDef } from "@/components/pcf/masterdata-ui";
import { Badge, buttonStyles, Card, CardHeader, cx, EmptyState, PageHeader } from "@/components/ui";
import { deletePcfAllocationKey, savePcfAllocationKey, savePcfOutput } from "@/lib/actions/pcf-reporting";
import { db } from "@/lib/db";
import { requirePcfAccess } from "@/lib/pcf/access";
import { keyShare, valueKey } from "@/lib/pcf/calc";
import { FACTOR_KIND_SHORT, formatFactor } from "@/lib/pcf/factors";
import { loadReport } from "@/lib/pcf/report-server";

const fmt = (n: number, d = 2) => new Intl.NumberFormat("da-DK", { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);
const plain = (n: number | null | undefined) => (n === null || n === undefined ? "" : new Intl.NumberFormat("da-DK", { maximumFractionDigits: 6, useGrouping: false }).format(n));

export default async function PcfProductReport({ params, searchParams }: PageProps<"/org/[orgId]/pcf/reporting/[productId]">) {
  const { orgId, productId } = await params;
  const sp = await searchParams;
  const { access } = await requirePcfAccess(orgId);
  const year = Number(sp.year) >= 2000 && Number(sp.year) <= 2100 ? Number(sp.year) : new Date().getFullYear();
  const product = await db.pcfProduct.findFirst({ where: { id: productId, archivedAt: null, company: { organizationId: orgId } } });
  if (!product || !access.canViewCompany(product.companyId)) notFound();
  const canEdit = access.canEditCompany(product.companyId);
  const back = `/org/${orgId}/pcf/reporting?company=${product.companyId}&year=${year}`;
  const flowHref = `/org/${orgId}/pcf/products/${productId}?year=${year}`;

  const flowRow = await db.pcfFlow.findUnique({ where: { productId_year: { productId, year } }, select: { id: true, _count: { select: { nodes: true } } } });
  const exportId = flowRow && flowRow._count.nodes > 0 ? flowRow.id : null;
  const header = (
    <>
      <Link href={back} className="text-sm text-neutral-600 hover:text-neutral-900">
        ← Rapportering {year}
      </Link>
      <PageHeader
        title={`${product.name} · ${year}`}
        description="Angiv produceret mængde og fordel forbruget pr. linje. PCF beregnes løbende (vugge til port)."
        action={
          <span className="flex flex-wrap items-center gap-4">
            <Link href={flowHref} className="text-sm font-medium text-brand-700 hover:underline">
              Procesflow →
            </Link>
            {exportId && (
              <a href={`/api/pcf/flows/${exportId}/export`} download className={buttonStyles.primary}>
                Eksportér til Excel
              </a>
            )}
          </span>
        }
      />
    </>
  );
  if (!flowRow || flowRow._count.nodes === 0) {
    return (
      <>
        {header}
        <Card>
          <EmptyState>
            Produktet har intet procesflow for {year}.{" "}
            <Link href={flowHref} className="font-medium text-brand-700 hover:underline">
              Byg flowet først →
            </Link>
          </EmptyState>
        </Card>
      </>
    );
  }

  const r = await loadReport(flowRow.id);
  const { flow, result } = r;
  const flowId = flow.id;
  const keysForEditor = r.keys.map((k) => ({ id: k.id, name: k.name, share: keyShare(k) }));
  const included = r.lines.filter((l) => l.include);
  const excluded = r.lines.filter((l) => !l.include);
  const unit = flow.outputUnit ?? "enhed";
  const rowFor = (lineKey: string, assignmentId?: string) => result.rows.find((x) => x.lineKey === lineKey && (assignmentId === undefined || x.factor?.assignmentId === assignmentId));

  const keyFields = (k?: (typeof r.keys)[number]): FieldDef[] => [
    { name: "name", label: "Navn", type: "text", required: true, defaultValue: k?.name, placeholder: "fx Masseandel" },
    { name: "productValue", label: "Produktets værdi", type: "text", required: true, defaultValue: plain(k?.productValue), placeholder: "fx 1416,1" },
    { name: "totalValue", label: "Total", type: "text", required: true, defaultValue: plain(k?.totalValue), placeholder: "fx 12142" },
    { name: "unit", label: "Enhed", type: "text", defaultValue: k?.unit ?? "", placeholder: "fx ton, timer, m²" },
    { name: "note", label: "Note", type: "textarea", defaultValue: k?.note ?? "", placeholder: "fx Produktets masse af den samlede produktion" },
  ];

  return (
    <>
      {header}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Produceret mængde" description="Mængden af produktet i året, som udledningen fordeles på." />
          <div className="px-5 py-4">
            {canEdit ? (
              <PcfForm
                action={savePcfOutput}
                hidden={{ orgId, flowId }}
                submitLabel="Gem mængde"
                fields={[
                  { name: "outputQuantity", label: "Mængde", type: "text", required: true, defaultValue: plain(flow.outputQuantity), placeholder: "fx 1416,1" },
                  { name: "outputUnit", label: "Enhed", type: "text", required: true, defaultValue: flow.outputUnit ?? "", suggestions: ["ton", "kg", "stk", "L", "m3", "m2", "timer"] },
                  { name: "kgPerUnit", label: "kg pr. enhed", type: "text", defaultValue: plain(flow.kgPerUnit), hint: "Valgfrit. Giver PCF pr. kg (fx 1000 for ton)." },
                  { name: "outputNote", label: "Note", type: "textarea", defaultValue: flow.outputNote ?? "", placeholder: "fx Baseret på summen af kendte input" },
                ]}
              />
            ) : (
              <p className="text-sm">
                {flow.outputQuantity ? `${fmt(flow.outputQuantity)} ${unit}` : "Ikke angivet"}
                {flow.outputNote && <span className="block text-neutral-600">{flow.outputNote}</span>}
              </p>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Resultat" description="Vugge til port. Ikke en verificeret LCA, EPD eller ISO 14067-undersøgelse." />
          <div className="space-y-4 px-5 py-4">
            <div>
              <p className="text-3xl font-semibold tabular-nums tracking-tight">{result.perUnit !== null ? fmt(result.perUnit, result.perUnit < 10 ? 3 : 2) : "–"}</p>
              <p className="text-sm text-neutral-600">kg CO2e pr. {unit}</p>
              {result.perKg !== null && <p className="mt-1 text-sm tabular-nums text-neutral-700">{fmt(result.perKg, 3)} kg CO2e pr. kg produkt</p>}
              {result.perUnit === null && <p className="mt-1 text-sm text-amber-800">Angiv produceret mængde for at få PCF pr. enhed.</p>}
            </div>
            <dl className="grid grid-cols-4 gap-2 text-sm">
              {[
                ["I alt", result.total],
                ["Scope 1", result.s1],
                ["Scope 2", result.s2],
                ["Scope 3", result.s3],
              ].map(([label, v]) => (
                <div key={label as string} className="rounded-md bg-neutral-50 px-2 py-1.5">
                  <dt className="text-xs text-neutral-500">{label}</dt>
                  <dd className="font-medium tabular-nums">{fmt((v as number) / 1000)} t</dd>
                </div>
              ))}
            </dl>
            {result.total > 0 && (
              <div className="flex h-2 overflow-hidden rounded-full bg-neutral-100" aria-hidden>
                <div className="bg-brand-800" style={{ width: `${(result.s1 / result.total) * 100}%` }} />
                <div className="bg-brand-500" style={{ width: `${(result.s2 / result.total) * 100}%` }} />
                <div className="bg-brand-200" style={{ width: `${(result.s3 / result.total) * 100}%` }} />
              </div>
            )}
            {result.gaps.length > 0 && (
              <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
                {result.gaps.length} datahul: {result.gaps.filter((g) => g.status === "no-factor").length} linjer uden faktor og {result.gaps.filter((g) => g.status === "no-quantity").length} uden mængde. De tæller som 0.
              </p>
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Fordelingsnøgler" description="Bruges til at fordele en total (fx lokationens el) efter produktets andel, fx masse, timer eller areal. Gælder for dette produkt og år." />
        {r.keys.length === 0 ? (
          <EmptyState>Ingen nøgler. Brug dem, når forbruget kun kendes for hele lokationen.</EmptyState>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {r.keys.map((k) => (
              <PcfRow
                key={k.id}
                grid="grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.6fr)_2rem]"
                cells={[
                  <span key="n" className="font-medium">{k.name}</span>,
                  <span key="v" className="tabular-nums">
                    {fmt(k.productValue)} af {fmt(k.totalValue)} {k.unit ?? ""}
                  </span>,
                  <span key="s" className="tabular-nums">{fmt(keyShare(k) * 100)} %</span>,
                ]}
                editLabel={`Ret ${k.name}`}
                editor={
                  canEdit && (
                    <>
                      <PcfForm action={savePcfAllocationKey} fields={keyFields(k)} hidden={{ orgId, flowId, id: k.id }} submitLabel="Gem nøgle" />
                      <DeleteButton action={deletePcfAllocationKey} hidden={{ orgId, flowId, id: k.id }} confirm={`Slet nøglen "${k.name}"?`} />
                    </>
                  )
                }
              />
            ))}
          </ul>
        )}
        {canEdit && (
          <AddSection label="Tilføj fordelingsnøgle">
            <PcfForm action={savePcfAllocationKey} fields={keyFields()} hidden={{ orgId, flowId }} submitLabel="Opret nøgle" resetOnSuccess />
          </AddSection>
        )}
      </Card>

      <Card className="mt-6">
        <CardHeader title="Mængder pr. linje" description="Mængden angives i faktorens enhed. Brug procent eller en nøgle, når kun lokationens samlede forbrug kendes." />
        <ul className="divide-y divide-neutral-100">
          {included.map((l) => (
            <li key={l.key} className="px-5 py-3">
              <p className="text-sm">
                <span className="text-neutral-600">{l.path.join(" | ")} | </span>
                <span className="font-medium">{l.label.split(" | ").at(-1)}</span>
                {l.detail && <span className="ml-2 text-xs text-neutral-500">{l.detail}</span>}
              </p>
              {l.factors.length === 0 ? (
                <p className="mt-1 flex items-center gap-2 text-sm">
                  <Badge tone="amber">Mangler faktor</Badge>
                  <Link href={l.automatic ? flowHref : `/org/${orgId}/pcf/factors?company=${product.companyId}`} className="text-brand-700 hover:underline">
                    Vælg faktor →
                  </Link>
                </p>
              ) : (
                <div className="mt-2 space-y-3">
                  {l.factors.map((f) => {
                    const row = rowFor(l.key, f.assignmentId);
                    return (
                      <div key={f.assignmentId} className="grid gap-3 rounded-lg border border-neutral-200 p-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_9rem]">
                        <div className="min-w-0 text-sm">
                          <p className="font-medium">
                            <span className="mr-1.5 rounded bg-neutral-100 px-1 text-xs font-semibold text-neutral-600">{FACTOR_KIND_SHORT[f.kind as keyof typeof FACTOR_KIND_SHORT]}</span>
                            {f.title}
                          </p>
                          <p className="text-xs tabular-nums text-neutral-500">
                            {formatFactor(f.scope1 + f.scope2 + f.scope3)} kg CO2e/{f.unit} · {f.source}
                          </p>
                        </div>
                        <LineValueEditor
                          orgId={orgId}
                          flowId={flowId}
                          lineKey={l.key}
                          assignmentId={f.assignmentId}
                          unit={f.unit}
                          value={r.values.get(valueKey(l.key, f.assignmentId))}
                          keys={keysForEditor}
                          esg={f.esg}
                          esgUnavailable={f.esgUnavailable}
                          disabled={!canEdit}
                        />
                        <div className="text-right text-sm tabular-nums">
                          {row?.status === "ok" ? (
                            <>
                              <p className="text-xs text-neutral-500">
                                {fmt(row.quantity!, 2)} {f.unit}
                              </p>
                              <p className="font-semibold">{fmt(row.total, 1)} kg</p>
                              <p className="text-xs text-neutral-500">CO2e</p>
                            </>
                          ) : (
                            <Badge tone="amber">Mangler mængde</Badge>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </li>
          ))}
        </ul>
        {excluded.length > 0 && (
          <p className={cx("border-t border-neutral-200 px-5 py-3 text-xs text-neutral-500")}>
            Udeladt i procesflowet: {excluded.map((l) => l.label).join(" · ")}
          </p>
        )}
      </Card>
    </>
  );
}
