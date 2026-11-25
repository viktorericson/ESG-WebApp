import Link from "next/link";
import { CompanyPicker } from "@/components/pcf/masterdata-ui";
import { Badge, Card, CardHeader, cx, EmptyState, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { getVisibleCompanies } from "@/lib/org-data";
import { requirePcfAccess } from "@/lib/pcf/access";
import { pcfSelection } from "@/lib/pcf/selection";
import { loadReport } from "@/lib/pcf/report-server";
import { PCF_STEPS } from "@/lib/pcf/steps";

const fmt = (n: number, d = 2) => new Intl.NumberFormat("da-DK", { maximumFractionDigits: d, minimumFractionDigits: d }).format(n);

export default async function PcfReporting({ params, searchParams }: PageProps<"/org/[orgId]/pcf/reporting">) {
  const { orgId } = await params;
  const sp = await searchParams;
  const { access } = await requirePcfAccess(orgId);
  const companies = await getVisibleCompanies(orgId, access);
  const step = PCF_STEPS.find((s) => s.slug === "reporting")!;
  const { year, companyId } = await pcfSelection(sp);
  const company = companies.find((c) => c.id === companyId) ?? companies[0];
  const thisYear = new Date().getFullYear();
  const base = `/org/${orgId}/pcf/reporting`;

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

  const products = await db.pcfProduct.findMany({
    where: { companyId: company.id, archivedAt: null },
    orderBy: { name: "asc" },
    include: { flows: { select: { id: true, year: true, _count: { select: { nodes: true } } } } },
  });
  const years = [...new Set([thisYear, thisYear - 1, thisYear - 2, year, ...products.flatMap((p) => p.flows.map((f) => f.year))])].sort((a, b) => b - a);
  const reports = await Promise.all(
    products.map(async (p) => {
      const f = p.flows.find((x) => x.year === year && x._count.nodes > 0);
      return { product: p, report: f ? await loadReport(f.id) : null };
    }),
  );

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
        <CardHeader title={`PCF ${year}`} description="Produkternes klimaaftryk fra vugge til port. Vælg et produkt for at angive mængder." />
        {products.length === 0 ? (
          <EmptyState>
            Ingen produkter. Opret dem under{" "}
            <Link href={`/org/${orgId}/pcf/products?company=${company.id}&year=${year}`} className="font-medium text-brand-700 hover:underline">
              Produkter
            </Link>
            .
          </EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="border-b border-neutral-200 text-left text-xs text-neutral-500">
                <tr>
                  <th className="px-5 py-2 font-medium">Produkt</th>
                  <th className="px-3 py-2 text-right font-medium">Produceret</th>
                  <th className="px-3 py-2 text-right font-medium">t CO2e i alt</th>
                  <th className="px-3 py-2 text-right font-medium">kg CO2e pr. enhed</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                  <th className="px-5 py-2" />
                </tr>
              </thead>
              <tbody>
                {reports.map(({ product: p, report }) => {
                  const res = report?.result;
                  return (
                    <tr key={p.id} className="border-b border-neutral-100 last:border-0">
                      <td className="px-5 py-2.5">
                        <Link href={`${base}/${p.id}?year=${year}`} className="font-medium text-brand-700 hover:underline">
                          {p.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{report?.flow.outputQuantity ? `${fmt(report.flow.outputQuantity)} ${report.flow.outputUnit ?? ""}` : "–"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{res ? fmt(res.total / 1000) : "–"}</td>
                      <td className="px-3 py-2.5 text-right font-medium tabular-nums">{res?.perUnit != null ? fmt(res.perUnit, 3) : "–"}</td>
                      <td className="px-3 py-2.5">
                        {!report ? (
                          <Badge>Intet procesflow</Badge>
                        ) : res && res.gaps.length > 0 ? (
                          <Badge tone="amber">{res.gaps.length} datahul</Badge>
                        ) : res?.perUnit == null ? (
                          <Badge tone="amber">Mangler mængde</Badge>
                        ) : (
                          <Badge tone="green">Komplet</Badge>
                        )}
                      </td>
                      <td className="px-5 py-2.5 text-right">
                        {report && (
                          <a href={`/api/pcf/flows/${report.flow.id}/export`} download className="text-sm font-medium text-brand-700 hover:underline">
                            Excel
                          </a>
                        )}
                      </td>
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
