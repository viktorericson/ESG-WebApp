import Link from "next/link";
import { Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { db } from "@/lib/db";
import { getVisibleCompanies } from "@/lib/org-data";
import { requirePcfAccess } from "@/lib/pcf/access";
import { PCF_STEPS } from "@/lib/pcf/steps";

export default async function PcfOverview({ params }: PageProps<"/org/[orgId]/pcf">) {
  const { orgId } = await params;
  const { access, organization } = await requirePcfAccess(orgId);
  const companies = await getVisibleCompanies(orgId, access);
  const ids = companies.map((c) => c.id);
  const [sites, suppliers, products] = await Promise.all([
    db.pcfSite.groupBy({ by: ["companyId"], where: { companyId: { in: ids } }, _count: true }),
    db.pcfSupplier.groupBy({ by: ["companyId"], where: { companyId: { in: ids } }, _count: true }),
    db.pcfProduct.groupBy({ by: ["companyId"], where: { companyId: { in: ids }, archivedAt: null }, _count: true }),
  ]);
  const n = (rows: { companyId: string; _count: number }[], id: string) => rows.find((r) => r.companyId === id)?._count ?? 0;

  return (
    <>
      <PageHeader title={organization.name} description="Produkt-klimaaftryk (PCF): cradle-to-gate CO2e pr. produktenhed." />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader title="Selskaber" description="PCF opgøres pr. selskab. Stamdata og produkter hører til det selskab, der producerer." />
          {companies.length === 0 ? (
            <EmptyState>Du har ikke adgang til nogen selskaber.</EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-neutral-200 text-left text-xs text-neutral-500">
                  <tr>
                    <th className="px-5 py-2 font-medium">Selskab</th>
                    <th className="px-3 py-2 text-right font-medium">Lokationer</th>
                    <th className="px-3 py-2 text-right font-medium">Leverandører</th>
                    <th className="px-5 py-2 text-right font-medium">Produkter</th>
                  </tr>
                </thead>
                <tbody>
                  {companies.map((c) => (
                    <tr key={c.id} className="border-b border-neutral-100 last:border-0">
                      <td className="px-5 py-2.5">
                        <Link href={`/org/${orgId}/pcf/masterdata?company=${c.id}`} className="font-medium text-brand-700 hover:underline">
                          {c.name}
                        </Link>
                        <span className="ml-2 font-mono text-xs text-neutral-500">{c.cvr}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{n(sites, c.id)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{n(suppliers, c.id)}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums">{n(products, c.id)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader title="Sådan laver du en PCF" />
          <ol className="divide-y divide-neutral-100">
            {PCF_STEPS.map((s, i) => (
              <li key={s.slug} className="flex gap-3 px-5 py-3">
                <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700">{i + 1}</span>
                <div className="min-w-0">
                  <Link href={`/org/${orgId}/pcf/${s.slug}`} className="text-sm font-medium text-neutral-900 hover:text-brand-700 hover:underline">
                    {s.title}
                  </Link>
                  <p className="mt-0.5 text-xs text-neutral-600">{s.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </>
  );
}
