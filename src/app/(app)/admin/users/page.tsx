import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { UserPlus } from "lucide-react";

import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { FILL, ListPage, PageBody, PageHeader } from "@/components/shell/page-header";
import { buttonClass } from "@/components/ui/button";
import { UsersPagination } from "@/components/users/users-pagination";
import { UsersTable } from "@/components/users/users-table";
import { UsersToolbar } from "@/components/users/users-toolbar";
import { MODULES } from "@/config/modules";
import { can } from "@/lib/authorization/server";
import {
  fetchRoleOptions,
  fetchUserList,
  parseUserListQuery,
  userListHref,
  type UserListQuery,
} from "@/lib/users/list";

export const metadata: Metadata = { title: "Users" };

const PAGE = MODULES.find((m) => m.key === "admin_users")!;

// User Management list (kickoff §7.4). The title shows at once; the permission check and
// the data load inside <Suspense>, so navigating here is instant. Checked on the server:
// hiding the menu item is not enough, and list_users checks users.view again in the database.
export default function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  return (
    <ListPage>
      <PageHeader
        title={PAGE.label}
        actions={
          <Suspense fallback={null}>
            <NewUserButton />
          </Suspense>
        }
      />
      <PageBody fill>
        <Suspense fallback={<ContentLoading label="Loading users…" rows={6} />}>
          <UsersContent searchParams={searchParams} />
        </Suspense>
      </PageBody>
    </ListPage>
  );
}

// Shown only to people who may create users; the New user page and the database check again.
async function NewUserButton() {
  if (!(await can("users.create"))) return null;
  return (
    <Link href="/admin/users/new" className={buttonClass.primary}>
      <UserPlus aria-hidden className="size-4" />
      New user
    </Link>
  );
}

async function UsersContent({
  searchParams,
}: {
  searchParams: PageProps<"/admin/users">["searchParams"];
}) {
  if (!(await can("users.view"))) return <NoAccess />;

  const query = parseUserListQuery(await searchParams);
  const roles = await fetchRoleOptions();

  return (
    <div className={`space-y-4 ${FILL}`}>
      <UsersToolbar query={query} roles={roles} />
      {/* A new key per search shows the loading state while the next results load. */}
      <Suspense key={userListHref(query, {})} fallback={<UsersLoading />}>
        <UsersResults query={query} />
      </Suspense>
    </div>
  );
}

async function UsersResults({ query }: { query: UserListQuery }) {
  const result = await fetchUserList(query);

  if (!result.ok) {
    return (
      <div role="alert" className="space-y-1 border-y border-line py-6">
        <p className="font-medium text-danger-ink">The user list could not be loaded.</p>
        <p className="text-sm text-muted">
          Refresh the page to try again. If it keeps happening, tell the system administrator.
        </p>
      </div>
    );
  }

  if (result.rows.length === 0) {
    const filtered = Boolean(query.search || query.roleId || query.status);
    return (
      <div className="space-y-2 border-y border-line py-10 text-center">
        <p className="font-medium text-ink">
          {filtered
            ? "No users match your search."
            : query.page > 1
              ? "This page is empty."
              : "There are no users yet."}
        </p>
        {(filtered || query.page > 1) && (
          <Link
            href={filtered ? "/admin/users" : userListHref(query, { page: 1 })}
            className="text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover"
          >
            {filtered ? "Clear filters" : "Go to the first page"}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${FILL}`}>
      <UsersTable rows={result.rows} query={query} />
      <UsersPagination query={query} total={result.total} />
    </div>
  );
}

function UsersLoading() {
  return (
    <div role="status" className="space-y-3 border-y border-line py-4">
      <span className="sr-only">Loading users…</span>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} aria-hidden className="h-6 animate-pulse rounded bg-surface" />
      ))}
    </div>
  );
}
