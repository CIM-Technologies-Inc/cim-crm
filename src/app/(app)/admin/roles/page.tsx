import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Check, Minus } from "lucide-react";

import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { StatusDot } from "@/components/ui/status-dot";
import { MODULES } from "@/config/modules";
import { can } from "@/lib/authorization/server";
import {
  PERMISSION_LABELS,
  fetchRolesOverview,
  type PermissionGroup,
  type RoleSummary,
} from "@/lib/roles/overview";

export const metadata: Metadata = { title: "Roles & Permissions" };

const PAGE = MODULES.find((m) => m.key === "admin_roles")!;

// Roles & Permissions (view only, kickoff §6.2). The title shows at once; the permission
// check and the reads run on the server inside <Suspense>. Row Level Security limits the
// reads to roles.view as well. Nothing on this page changes data.
export default function RolesPage() {
  return (
    <>
      <PageHeader title={PAGE.label} description={PAGE.description} />
      <PageBody>
        <Suspense fallback={<ContentLoading label="Loading roles…" rows={8} />}>
          <Content />
        </Suspense>
      </PageBody>
    </>
  );
}

async function Content() {
  if (!(await can("roles.view"))) return <NoAccess />;
  const [overview, canViewUsers] = await Promise.all([fetchRolesOverview(), can("users.view")]);

  if (!overview.ok) {
    return (
      <div role="alert" className="max-w-3xl space-y-1 border-y border-line py-6">
        <p className="font-medium text-danger-ink">Roles and permissions could not be loaded.</p>
        <p className="text-sm text-muted">
          Refresh the page to try again. If it keeps happening, tell the system administrator.
        </p>
      </div>
    );
  }

  const { roles, groups } = overview;
  const permissionCount = groups.reduce((n, g) => n + g.permissions.length, 0);

  return (
    <div className="space-y-8">
      <p className="max-w-3xl rounded-lg border-l-4 border-line-strong bg-surface px-3 py-2 text-sm text-ink">
        Roles and permissions are read-only for now. Changing what a role can do will come in a
        later update.
      </p>
      <RolesList roles={roles} permissionCount={permissionCount} canViewUsers={canViewUsers} />
      <PermissionMatrix roles={roles} groups={groups} />
    </div>
  );
}

function RolesList({
  roles,
  permissionCount,
  canViewUsers,
}: {
  roles: RoleSummary[];
  permissionCount: number;
  canViewUsers: boolean;
}) {
  return (
    <section aria-labelledby="roles-heading" className="max-w-4xl space-y-3">
      <h2 id="roles-heading" className="font-heading text-base font-semibold text-ink">
        Roles
      </h2>
      <ul className="divide-y divide-line-soft border-y border-line">
        {roles.map((r) => {
          const users = `${r.userCount} ${r.userCount === 1 ? "user" : "users"}`;
          return (
            <li
              key={r.id}
              className="grid gap-1 py-3 text-sm sm:grid-cols-[minmax(10rem,14rem)_1fr_auto] sm:items-baseline sm:gap-4"
            >
              <div className="flex flex-wrap items-baseline gap-x-2">
                <p className="font-semibold text-ink">{r.name}</p>
                {!r.isActive && <StatusDot tone="off">Retired</StatusDot>}
              </div>
              <p className={r.description ? "text-ink/80" : "text-muted"}>
                {r.description ?? "No description yet."}
              </p>
              <p className="whitespace-nowrap text-[13px] text-muted sm:text-right">
                {r.permissionKeys.size} of {permissionCount} permissions ·{" "}
                {canViewUsers && r.userCount > 0 ? (
                  <Link
                    href={`/admin/users?role=${r.id}`}
                    className="text-brand underline-offset-2 hover:underline"
                  >
                    {users}
                  </Link>
                ) : (
                  users
                )}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Allowed({ yes }: { yes: boolean }) {
  return yes ? (
    <>
      <Check aria-hidden="true" className="mx-auto size-4 text-brand" />
      <span className="sr-only">Allowed</span>
    </>
  ) : (
    <>
      <Minus aria-hidden="true" className="mx-auto size-4 text-line-strong" />
      <span className="sr-only">Not allowed</span>
    </>
  );
}

function PermissionMatrix({ roles, groups }: { roles: RoleSummary[]; groups: PermissionGroup[] }) {
  return (
    <section aria-labelledby="matrix-heading" className="space-y-3">
      <h2 id="matrix-heading" className="font-heading text-base font-semibold text-ink">
        What each role can do
      </h2>

      {/* Tablets and wider: permissions down the side, roles across the top. */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[52rem] border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">Permissions granted by each role</caption>
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-medium">
                Permission
              </th>
              {roles.map((r) => (
                <th
                  key={r.id}
                  scope="col"
                  className="w-24 border-b border-line px-2 py-2.5 text-center align-bottom font-medium"
                >
                  {r.name}
                  {!r.isActive && <span className="block font-normal">(retired)</span>}
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.module}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={roles.length + 1}
                  className="border-b border-line-soft bg-surface/70 px-3 pb-1.5 pt-3 text-xs font-semibold uppercase tracking-wide text-muted"
                >
                  {g.label}
                </th>
              </tr>
              {g.permissions.map((p) => (
                <tr key={p.key} className="hover:bg-surface/60">
                  <th scope="row" className="border-b border-line-soft px-3 py-2.5 font-normal">
                    <span className="block font-medium text-ink">
                      {PERMISSION_LABELS[p.key] ?? p.description}
                    </span>
                    <span className="block text-[13px] text-muted">{p.description}</span>
                  </th>
                  {roles.map((r) => (
                    <td key={r.id} className="border-b border-line-soft px-2 py-2.5 text-center">
                      <Allowed yes={r.permissionKeys.has(p.key)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>

      {/* Phones: one block per role, listing what it can do. */}
      <div className="space-y-5 md:hidden">
        {roles.map((r) => {
          const allowed = groups.flatMap((g) =>
            g.permissions
              .filter((p) => r.permissionKeys.has(p.key))
              .map((p) => ({ ...p, area: g.label })),
          );
          return (
            <section key={r.id} aria-label={r.name} className="space-y-1.5">
              <h3 className="text-sm font-semibold text-ink">
                {r.name}
                {!r.isActive && <span className="font-normal text-muted"> (retired)</span>}
              </h3>
              {allowed.length === 0 ? (
                <p className="border-y border-line-soft py-2.5 text-sm text-muted">
                  No permissions yet.
                </p>
              ) : (
                <ul className="divide-y divide-line-soft border-y border-line-soft text-sm">
                  {allowed.map((p) => (
                    <li key={p.key} className="flex gap-2 py-2.5">
                      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-brand" />
                      <span>
                        <span className="block text-ink">
                          {PERMISSION_LABELS[p.key] ?? p.description}
                        </span>
                        <span className="block text-[13px] text-muted">{p.area}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}
