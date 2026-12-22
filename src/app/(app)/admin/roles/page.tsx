import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Check, Minus, ShieldCheck } from "lucide-react";

import { AddRoleButton, RoleEditor } from "@/components/roles/role-editor";
import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { StatusDot } from "@/components/ui/status-dot";
import { MODULES } from "@/config/modules";
import { can, getCurrentUser } from "@/lib/authorization/server";
import {
  fetchMyRoleId,
  fetchRoleHistory,
  fetchRolesOverview,
  type PermissionGroup,
  type RoleSummary,
} from "@/lib/roles/overview";

export const metadata: Metadata = { title: "Roles & Permissions" };

const PAGE = MODULES.find((m) => m.key === "admin_roles")!;

const VIEWS = [
  { key: "edit", label: "Roles" },
  { key: "compare", label: "Compare all roles" },
] as const;
type View = (typeof VIEWS)[number]["key"];

// Roles & Permissions (migration 21, OD-2). The title shows at once; the permission checks
// and the reads run on the server inside <Suspense>. Row Level Security limits the reads to
// roles.view as well. "Roles" shows one role at a time, editable with roles.update; "Compare
// all roles" is the read-only grid of every role and permission.
export default function RolesPage({ searchParams }: PageProps<"/admin/roles">) {
  return (
    <>
      <PageHeader title={PAGE.label} description={PAGE.description} />
      <PageBody>
        <Suspense fallback={<ContentLoading label="Loading roles…" rows={8} />}>
          <Content searchParams={searchParams} />
        </Suspense>
      </PageBody>
    </>
  );
}

async function Content({
  searchParams,
}: {
  searchParams: PageProps<"/admin/roles">["searchParams"];
}) {
  if (!(await can("roles.view"))) return <NoAccess />;
  const params = await searchParams;
  const view: View = params.view === "compare" ? "compare" : "edit";
  const roleParam = typeof params.role === "string" ? params.role : undefined;

  const [overview, canViewUsers, canUpdate, canViewHistory, me] = await Promise.all([
    fetchRolesOverview(),
    can("users.view"),
    can("roles.update"),
    can("audit_logs.view"),
    getCurrentUser(),
  ]);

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
    <div className="space-y-6">
      <ViewTabs current={view} roleParam={roleParam} />
      {view === "compare" ? (
        <div className="space-y-8">
          <RolesList roles={roles} permissionCount={permissionCount} canViewUsers={canViewUsers} />
          <PermissionMatrix roles={roles} groups={groups} />
        </div>
      ) : (
        <EditView
          roles={roles}
          groups={groups}
          roleParam={roleParam}
          canUpdate={canUpdate}
          canViewUsers={canViewUsers}
          canViewHistory={canViewHistory}
          myRoleId={await fetchMyRoleId(me.id)}
        />
      )}
    </div>
  );
}

function ViewTabs({ current, roleParam }: { current: View; roleParam: string | undefined }) {
  return (
    <nav aria-label="Roles & Permissions views">
      <ul className="inline-flex gap-1 rounded-xl border border-line bg-card p-1 shadow-sm">
        {VIEWS.map((v) => {
          const active = v.key === current;
          const query = new URLSearchParams();
          if (v.key === "compare") query.set("view", "compare");
          else if (roleParam) query.set("role", roleParam);
          const href = query.size > 0 ? `/admin/roles?${query}` : "/admin/roles";
          return (
            <li key={v.key}>
              <Link
                href={href}
                scroll={false}
                aria-current={active ? "page" : undefined}
                className={`inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-semibold no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${
                  active ? "bg-brand text-white" : "text-muted hover:bg-surface hover:text-ink"
                }`}
              >
                {v.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

async function EditView({
  roles,
  groups,
  roleParam,
  canUpdate,
  canViewUsers,
  canViewHistory,
  myRoleId,
}: {
  roles: RoleSummary[];
  groups: PermissionGroup[];
  roleParam: string | undefined;
  canUpdate: boolean;
  canViewUsers: boolean;
  canViewHistory: boolean;
  myRoleId: string | null;
}) {
  const active = roles.filter((r) => r.isActive);
  const retired = roles.filter((r) => !r.isActive);
  const current = roles.find((r) => r.id === roleParam) ?? active[0] ?? roles[0];
  if (!current) return <p className="text-sm text-muted">There are no roles yet.</p>;

  const history = await fetchRoleHistory(current.id);

  return (
    <div className="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)] md:items-start">
      <div className="space-y-3">
        {canUpdate && <AddRoleButton roles={active.map((r) => ({ id: r.id, name: r.name }))} />}
        <nav aria-label="Roles">
          <RoleLinks roles={active} currentId={current.id} myRoleId={myRoleId} />
          {retired.length > 0 && (
            <>
              <p className="mb-1 mt-4 px-1 text-xs font-semibold uppercase tracking-wide text-muted">
                Retired
              </p>
              <RoleLinks roles={retired} currentId={current.id} myRoleId={myRoleId} />
            </>
          )}
        </nav>
      </div>

      <div className="max-w-3xl">
        <RoleEditor
          key={current.id}
          role={{
            id: current.id,
            name: current.name,
            description: current.description,
            isActive: current.isActive,
            isCustom: current.isCustom,
            version: current.version,
            userCount: current.userCount,
            granted: [...current.permissionKeys],
          }}
          groups={groups}
          canUpdate={canUpdate}
          isOwnRole={current.id === myRoleId}
          history={history?.entries ?? null}
          historyTotal={history?.total ?? 0}
          historyHref={canViewHistory ? "/admin/change-history?event=roles" : null}
          usersHref={canViewUsers ? `/admin/users?role=${current.id}` : null}
        />
      </div>
    </div>
  );
}

function RoleLinks({
  roles,
  currentId,
  myRoleId,
}: {
  roles: RoleSummary[];
  currentId: string;
  myRoleId: string | null;
}) {
  return (
    <ul className="flex gap-2 overflow-x-auto pb-1 md:flex-col md:gap-1 md:overflow-visible md:rounded-xl md:border md:border-line md:bg-card md:p-2 md:shadow-sm">
      {roles.map((r) => {
        const selected = r.id === currentId;
        return (
          <li key={r.id} className="shrink-0">
            <Link
              href={`/admin/roles?role=${r.id}`}
              scroll={false}
              aria-current={selected ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg border px-3 py-2 text-sm no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand md:border-transparent ${
                selected
                  ? "border-brand bg-brand-soft font-semibold text-brand-hover"
                  : "border-line bg-card text-ink hover:bg-surface md:bg-transparent"
              }`}
            >
              <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
              <span className="whitespace-nowrap md:flex-1 md:whitespace-normal">
                {r.name}
                {r.id === myRoleId && <span className="sr-only"> (your role)</span>}
              </span>
              <span
                className={`text-[12px] tabular-nums ${selected ? "text-brand-hover" : "text-muted"}`}
              >
                <span className="sr-only">, </span>
                {r.userCount}
                <span className="sr-only"> {r.userCount === 1 ? "user" : "users"}</span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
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
                    <span className="block font-medium text-ink">{p.label}</span>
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
                        <span className="block text-ink">{p.label}</span>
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
