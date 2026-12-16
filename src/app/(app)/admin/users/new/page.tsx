import type { Metadata } from "next";
import { Suspense } from "react";

import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { can } from "@/lib/authorization/server";
import { fetchRoleOptions } from "@/lib/users/list";

import { CreateUser } from "./create-user-form";

export const metadata: Metadata = { title: "New user" };

// Create user (kickoff §7.4). The title shows at once; the permission check and the role
// list load inside <Suspense>. The Server Function and the database check users.create again.
export default function NewUserPage() {
  return (
    <>
      <PageHeader
        title="New user"
        description="Create an account and give it a role. The user sets their own password at first sign-in."
        breadcrumb={[{ label: "Users", href: "/admin/users" }]}
      />
      <PageBody>
        <Suspense fallback={<ContentLoading rows={4} label="Loading form…" />}>
          <Content />
        </Suspense>
      </PageBody>
    </>
  );
}

async function Content() {
  if (!(await can("users.create"))) return <NoAccess />;
  const roles = await fetchRoleOptions({ activeOnly: true });
  return (
    <div className="max-w-xl">
      <CreateUser roles={roles} />
    </div>
  );
}
