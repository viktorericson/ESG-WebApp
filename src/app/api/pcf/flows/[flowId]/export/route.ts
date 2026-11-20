import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { requirePcfAccess } from "@/lib/pcf/access";
import { buildPcfWorkbook, exportFileName } from "@/lib/pcf/export";
import { loadReport, toExportData } from "@/lib/pcf/report-server";

/** Excel-eksport af et produkts PCF for et år (samme opbygning som Qlik's "Export PCF to Excel") */
export async function GET(_req: Request, ctx: RouteContext<"/api/pcf/flows/[flowId]/export">) {
  const { flowId } = await ctx.params;
  const flow = await db.pcfFlow.findUnique({ where: { id: flowId }, select: { product: { select: { companyId: true, company: { select: { organizationId: true } } } } } });
  if (!flow) return new NextResponse("Ikke fundet", { status: 404 });
  const orgId = flow.product.company.organizationId;
  const { user, access } = await requirePcfAccess(orgId);
  if (!access.canViewCompany(flow.product.companyId)) return new NextResponse("Ikke fundet", { status: 404 });

  const report = await loadReport(flowId);
  const data = toExportData(report, user.email);
  const buffer = await buildPcfWorkbook(data).xlsx.writeBuffer();
  await audit({ organizationId: orgId, userId: user.id, action: "pcf.export", entityType: "PcfFlow", entityId: flowId, data: { product: data.productName, year: data.year } });

  const name = exportFileName(data);
  return new NextResponse(new Uint8Array(buffer as ArrayBuffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
}
