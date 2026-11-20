import { redirect } from "next/navigation";
import { requireOrgAccess } from "@/lib/auth";
import { fallbackHome } from "@/lib/modules";

/** ESG-siderne. Er ESG slået fra for koncernen, sendes brugeren til PCF (eller indstillinger). */
export default async function EsgLayout({ children, params }: LayoutProps<"/org/[orgId]">) {
  const { orgId } = await params;
  const { organization } = await requireOrgAccess(orgId);
  if (!organization.esgEnabled) redirect(fallbackHome(orgId, organization, "esg"));
  return children;
}
