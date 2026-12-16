import type { Metadata } from "next";
import { Suspense } from "react";

import { ContentLoading } from "@/components/shell/content-loading";
import { InProgressPanel } from "@/components/shell/in-progress-page";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { MODULES } from "@/config/modules";
import { can } from "@/lib/authorization/server";

export const metadata: Metadata = { title: "Roles & Permissions" };

const PAGE = MODULES.find((m) => m.key === "admin_roles")!;

// Roles & Permissions (view only). The title shows at once; the permission check runs on the server inside
// <Suspense>, so navigating here is instant. Hiding the menu item is not enough.
export default function RolesPage() {
  return (
    <>
      <PageHeader title={PAGE.label} description={PAGE.description} />
      <PageBody>
        <Suspense fallback={<ContentLoading />}>
          <Content />
        </Suspense>
      </PageBody>
    </>
  );
}

async function Content() {
  if (!(await can("roles.view"))) return <NoAccess />;
  return <InProgressPanel module={PAGE} />;
}
