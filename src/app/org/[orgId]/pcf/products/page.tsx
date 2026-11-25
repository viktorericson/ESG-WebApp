import Link from "next/link";
import { AddSection, CompanyPicker, PcfForm } from "@/components/pcf/masterdata-ui";
import { Badge, Card, CardHeader, cx, EmptyState, PageHeader } from "@/components/ui";
import { savePcfProduct } from "@/lib/actions/pcf-masterdata";
import { db } from "@/lib/db";
import { getVisibleCompanies } from "@/lib/org-data";
import { requirePcfAccess } from "@/lib/pcf/access";
import { pcfSelection } from "@/lib/pcf/selection";
import { PCF_STEPS } from "@/lib/pcf/steps";

export default async function PcfProducts({ params, searchParams }: PageProps<"/org/[orgId]/pcf/products">) {
  const { orgId } = await params;
  const sp = await searchParams;
  const { access } = await requirePcfAccess(orgId);
  const companies = await getVisibleCompanies(orgId, access);
  const step = PCF_STEPS.find((s) => s.slug === "products")!;
  const { year, companyId } = await pcfSelection(sp);
  const company = companies.find((c) => c.id === companyId) ?? companies[0];
  const thisYear = new Date().getFullYear();
  const base = `/org/${orgId}/pcf/products`;

  if (!company) {
    return (
      <>
        <PageHeader title={step.title} description={step.detail} />
        <Card>
          <EmptyState>Du har ikke adgang til nogen selskaber.</EmptyState>
        </Card>
      </>
    );
  }
  const canEdit = access.canEditCompany(company.id);

  const products = await db.pcfProduct.findMany({
    where: { companyId: company.id, archivedAt: null },
    orderBy: { name: "asc" },
    include: { flows: { select: { year: true, updatedAt: true, _count: { select: { nodes: true, lines: true } } }, orderBy: { year: "desc" } } },
  });
  const years = [...new Set([thisYear + 1, thisYear, thisYear - 1, thisYear - 2, year, ...products.flatMap((p) => p.flows.map((f) => f.year))])].sort((a, b) => b - a);

  return (
    <>
      <PageHeader
        title={step.title}
        description={step.detail}
        action={companies.length > 1 && <CompanyPicker companies={companies.map((c) => ({ id: c.id, name: c.name }))} value={company.id} baseHref={`${base}?year=${year}`} />}
      />

      <nav aria-label="År" className="mb-6 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-sm font-medium text-neutral-700">År</span>
        {years.map((y) => (
          <Link
            key={y}
            href={`${base}?company=${company.id}&year=${y}`}
            aria-current={y === year ? "page" : undefined}
            className={cx(
              "rounded-full border px-3 py-1 text-sm font-medium tabular-nums",
              y === year ? "border-brand-600 bg-brand-600 text-white" : "border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50",
            )}
          >
            {y}
          </Link>
        ))}
      </nav>

      <Card>
        <CardHeader title={`Produkter ${year}`} description="Vælg et produkt for at bygge dets procesflow for året. Flowet afgør, hvilke kilder og komponenter der indgår i produktets PCF." />
        {products.length === 0 ? (
          <EmptyState>Ingen produkter endnu.</EmptyState>
        ) : (
          <ul className="divide-y divide-neutral-100">
            {products.map((p) => {
              const flow = p.flows.find((f) => f.year === year);
              const other = p.flows.find((f) => f.year !== year && f._count.nodes > 0);
              return (
                <li key={p.id}>
                  <Link href={`${base}/${p.id}?year=${year}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 hover:bg-neutral-50">
                    <span className="min-w-40 flex-1 font-medium text-brand-700">{p.name}</span>
                    {flow && flow._count.nodes > 0 ? (
                      <span className="text-sm text-neutral-600">
                        {flow._count.nodes} elementer · {flow._count.lines} PCF-linjer
                      </span>
                    ) : (
                      <Badge tone="amber">Intet flow for {year}</Badge>
                    )}
                    {!flow?._count.nodes && other && <span className="text-xs text-neutral-500">Flow findes for {other.year}</span>}
                    <span aria-hidden className="text-neutral-400">
                      →
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {canEdit && (
          <AddSection label="Tilføj produkt" defaultOpen={products.length === 0}>
            <PcfForm
              action={savePcfProduct}
              fields={[
                { name: "name", label: "Produktnavn", type: "text", required: true, placeholder: "fx AluPAC" },
                { name: "note", label: "Beskrivelse / note", type: "textarea" },
              ]}
              hidden={{ orgId, companyId: company.id }}
              submitLabel="Opret produkt"
              resetOnSuccess
            />
          </AddSection>
        )}
      </Card>
    </>
  );
}
