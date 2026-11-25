import { Suspense } from "react";
import { RememberPcfSelection } from "@/components/pcf/remember-selection";
import { requirePcfAccess } from "@/lib/pcf/access";

/** PCF-siderne. Er PCF slået fra for koncernen, sendes brugeren til ESG. */
export default async function PcfLayout({ children, params }: LayoutProps<"/org/[orgId]/pcf">) {
  const { orgId } = await params;
  await requirePcfAccess(orgId);
  return (
    <>
      <Suspense>
        <RememberPcfSelection orgId={orgId} />
      </Suspense>
      {children}
    </>
  );
}
