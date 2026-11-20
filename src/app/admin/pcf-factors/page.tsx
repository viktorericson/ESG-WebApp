import { ActionForm, SubmitButton } from "@/components/action-form";
import { FactorUpload } from "@/components/pcf/factor-upload";
import { Badge, Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { setCurrentPcfLibraryVersion } from "@/lib/actions/pcf-factors";
import { formatDate, requirePlatformAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { LIBRARY_INFO, LIBRARY_LABELS } from "@/lib/pcf/factor-import";
import type { PcfLibrary } from "@/generated/prisma/enums";

export const metadata = { title: "PCF-faktorer" };

const LIBRARIES: PcfLibrary[] = ["KLIMAKOMPASSET", "BR18", "BCD"];

export default async function AdminPcfFactors() {
  await requirePlatformAdmin();
  const versions = await db.pcfLibraryVersion.findMany({ orderBy: { importedAt: "desc" } });

  return (
    <>
      <PageHeader title="PCF-faktorer" description="De tre faktorbiblioteker i PCF-modulet. De holdes adskilt, og hver import er en version. Koncernerne vælger fra den aktuelle version." />
      <div className="space-y-6">
        {LIBRARIES.map((lib) => {
          const list = versions.filter((v) => v.library === lib);
          return (
            <Card key={lib}>
              <CardHeader
                title={LIBRARY_LABELS[lib]}
                description={
                  <>
                    {LIBRARY_INFO[lib].description}{" "}
                    <a href={LIBRARY_INFO[lib].sourceUrl} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline">
                      Kilde
                    </a>
                  </>
                }
              />
              {list.length === 0 ? (
                <EmptyState>Ingen versioner importeret.</EmptyState>
              ) : (
                <table className="w-full text-sm">
                  <thead className="border-b border-neutral-200 text-left text-xs text-neutral-500">
                    <tr>
                      <th className="px-5 py-2 font-medium">Version</th>
                      <th className="px-3 py-2 font-medium">Fil</th>
                      <th className="px-3 py-2 text-right font-medium">Faktorer</th>
                      <th className="px-3 py-2 font-medium">Importeret</th>
                      <th className="px-5 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((v) => (
                      <tr key={v.id} className="border-b border-neutral-100 last:border-0">
                        <td className="px-5 py-2.5 font-medium">
                          {v.version} {v.isCurrent && <Badge tone="green">Aktuel</Badge>}
                        </td>
                        <td className="px-3 py-2.5 text-neutral-600">{v.fileName ?? "–"}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{v.rowCount.toLocaleString("da-DK")}</td>
                        <td className="px-3 py-2.5 text-neutral-600">{formatDate(v.importedAt)}</td>
                        <td className="px-5 py-2.5 text-right">
                          {!v.isCurrent && (
                            <ActionForm action={setCurrentPcfLibraryVersion}>
                              <input type="hidden" name="id" value={v.id} />
                              <SubmitButton variant="secondary" pendingText="…">
                                Gør aktuel
                              </SubmitButton>
                            </ActionForm>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          );
        })}

        <Card>
          <CardHeader title="Importér ny version" description="Upload den officielle Excel-fil. Filens opbygning kontrolleres, før noget gemmes. Den nye version bliver den aktuelle; linjer, der bruger en ældre version, beholder den." />
          <FactorUpload libraries={LIBRARIES.map((l) => ({ value: l, label: LIBRARY_LABELS[l] }))} />
        </Card>
      </div>
    </>
  );
}
