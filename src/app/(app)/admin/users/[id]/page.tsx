import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { ChangeHistoryLink } from "@/components/ui/change-history-link";
import { buttonClass } from "@/components/ui/button";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { Avatar, LastSignIn, UserStatusPill } from "@/components/users/user-bits";
import { HistoryList } from "@/components/users/history-list";
import { ViewOnlyTag } from "@/components/ui/view-only-tag";
import {
  DisplayNameEditor,
  PasswordReset,
  PositionEditor,
  RoleChanger,
  StatusControl,
} from "@/components/users/user-actions";
import { can, getCurrentUser } from "@/lib/authorization/server";
import {
  fetchUserDetail,
  fetchUserHistory,
  historyHref,
  parseHistoryKind,
  type HistoryKind,
  type UserDetail,
} from "@/lib/users/detail";
import { fetchPositionSuggestions, fetchRoleOptions, type RoleOption } from "@/lib/users/list";

export const metadata: Metadata = { title: "User" };

const BREADCRUMB = [{ label: "Users", href: "/admin/users" }];

// User detail (kickoff §7.4). The user's name is the page title, so the whole page loads
// inside <Suspense>; the URL's id is read there too. Checked on the server, and
// get_user_detail / list_user_history check their permissions again in the database.
// The change controls show only with the matching permission; the Server Functions and the
// database check again. When a change is not possible, the page says why.
type Props = PageProps<"/admin/users/[id]">;

export default function UserPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<UserLoading />}>
      <UserContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function UserContent({
  params,
  searchParams,
}: {
  params: Props["params"];
  searchParams: Props["searchParams"];
}) {
  if (!(await can("users.view"))) {
    return (
      <>
        <PageHeader title="User" breadcrumb={BREADCRUMB} />
        <PageBody>
          <NoAccess />
        </PageBody>
      </>
    );
  }

  const { id } = await params;
  const result = await fetchUserDetail(id);

  if (!result.ok) {
    const notFound = result.reason === "not_found";
    return (
      <>
        <PageHeader title={notFound ? "User not found" : "User"} breadcrumb={BREADCRUMB} />
        <PageBody>
          <div
            role={notFound ? undefined : "alert"}
            className="max-w-3xl space-y-3 border-y border-line py-6"
          >
            <p className="font-medium text-ink">
              {notFound ? "There is no user at this address." : "This user could not be loaded."}
            </p>
            <p className="text-sm text-muted">
              {notFound
                ? "The link may be wrong. Find the user in the Users list."
                : "Refresh the page to try again. If it keeps happening, tell the system administrator."}
            </p>
            <Link href="/admin/users" className={buttonClass.secondary}>
              Back to Users
            </Link>
          </div>
        </PageBody>
      </>
    );
  }

  const user = result.user;
  const [me, showHistory, canUpdate, canAssign, canDeactivate] = await Promise.all([
    getCurrentUser(),
    can("audit_logs.view"),
    can("users.update"),
    can("roles.assign"),
    can("users.deactivate"),
  ]);
  const self = me.id === user.id;
  const deactivated = user.status === "deactivated";
  const controls: Controls = {
    canUpdate,
    canAssign,
    roles: canAssign ? await fetchRoleOptions({ activeOnly: true }) : [],
    positions: canUpdate ? await fetchPositionSuggestions() : [],
    roleUnavailable: self
      ? "You can't change your own role."
      : deactivated
        ? "Reactivate this user before changing their role."
        : undefined,
    passwordUnavailable: self
      ? "You can't reset your own password here."
      : deactivated
        ? "Reactivate this user before resetting their password."
        : undefined,
  };

  return (
    <>
      <PageHeader
        title={user.display_name}
        breadcrumb={BREADCRUMB}
        badge={<UserStatusPill user={user} />}
      />
      <PageBody>
        <div className="max-w-3xl space-y-8">
          {!canUpdate && !canAssign && !canDeactivate && (
            <ViewOnlyTag meaning="Your role can view users but not change them." />
          )}
          <Profile user={user} controls={controls} />
          {canDeactivate && (
            <section aria-labelledby="status-heading" className="space-y-3">
              <h2 id="status-heading" className="font-heading text-base font-semibold text-ink">
                Account status
              </h2>
              <StatusControl
                userId={user.id}
                userName={user.display_name}
                deactivated={deactivated}
                unavailable={self ? "You can't deactivate your own account." : undefined}
              />
            </section>
          )}
          {showHistory && <History user={user} kind={parseHistoryKind(await searchParams)} />}
        </div>
      </PageBody>
    </>
  );
}

interface Controls {
  canUpdate: boolean;
  canAssign: boolean;
  roles: RoleOption[];
  positions: string[];
  roleUnavailable?: string;
  passwordUnavailable?: string;
}

function Profile({ user, controls }: { user: UserDetail; controls: Controls }) {
  return (
    <section aria-labelledby="profile-heading" className="space-y-3">
      <div className="flex items-center gap-3">
        <Avatar name={user.display_name} size="lg" />
        <div className="min-w-0">
          <h2 id="profile-heading" className="sr-only">
            Profile
          </h2>
          <p className="truncate text-sm text-muted">{user.email}</p>
        </div>
      </div>
      <dl className="divide-y divide-line-soft border-y border-line text-sm">
        <Row label="Display name">
          <DisplayNameEditor
            userId={user.id}
            name={user.display_name}
            canEdit={controls.canUpdate}
          />
        </Row>
        <Row label="Role">
          {controls.canAssign ? (
            <RoleChanger
              userId={user.id}
              userName={user.display_name}
              currentRoleId={user.role_id}
              currentRoleName={user.role_name}
              positionFollowsRole={user.position_follows_role}
              roles={controls.roles}
              unavailable={controls.roleUnavailable}
            />
          ) : (
            (user.role_name ?? "No role")
          )}
        </Row>
        <Row label="Position">
          <PositionEditor
            userId={user.id}
            position={user.position}
            roleName={user.role_name}
            canEdit={controls.canUpdate}
            suggestions={controls.positions}
          />
        </Row>
        <Row label="Password">
          <div className="space-y-2">
            <p>
              {user.must_change_password ? (
                <>
                  Temporary password, not yet changed
                  {user.temp_password_set_at && (
                    <span className="text-muted">
                      {" "}
                      (set <LocalDateTime value={user.temp_password_set_at} />)
                    </span>
                  )}
                </>
              ) : user.password_changed_at ? (
                <>
                  Changed <LocalDateTime value={user.password_changed_at} />
                </>
              ) : (
                "Set by the user"
              )}
            </p>
            {controls.canUpdate && (
              <PasswordReset
                userId={user.id}
                userName={user.display_name}
                unavailable={controls.passwordUnavailable}
              />
            )}
          </div>
        </Row>
        <Row label="Last sign-in">
          <LastSignIn value={user.last_sign_in_at} />
        </Row>
        <Row label="Created">
          <LocalDateTime value={user.created_at} />
          {user.created_by_name && <span className="text-muted"> by {user.created_by_name}</span>}
        </Row>
        {user.deactivated_at && (
          <Row label="Deactivated">
            <LocalDateTime value={user.deactivated_at} />
            {user.deactivated_by_name && (
              <span className="text-muted"> by {user.deactivated_by_name}</span>
            )}
          </Row>
        )}
      </dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </div>
  );
}

const HISTORY_FILTERS: { kind: HistoryKind; label: string }[] = [
  { kind: "all", label: "All" },
  { kind: "changes", label: "Changes" },
  { kind: "sign_ins", label: "Sign-in activity" },
];

const EMPTY_TEXT: Record<HistoryKind, string> = {
  all: "No changes recorded yet.",
  changes: "No changes to this account yet.",
  sign_ins: "No sign-in activity recorded yet.",
};

// The latest 10 entries about this user, filtered by kind (?history=changes). Searching
// older entries happens on the Change History screen, opened already filtered to this user.
function History({ user, kind }: { user: UserDetail; kind: HistoryKind }) {
  const fullHistory = `/admin/change-history?${new URLSearchParams({
    about: user.email,
    ...(kind === "all" ? {} : { event: kind }),
  })}`;
  return (
    <section aria-labelledby="history-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="history-heading" className="font-heading text-base font-semibold text-ink">
          Recent activity
        </h2>
        <nav aria-label="Filter recent activity">
          <ul className="flex rounded-lg border border-line p-0.5 text-[13px]">
            {HISTORY_FILTERS.map((f) => {
              const active = f.kind === kind;
              return (
                <li key={f.kind}>
                  <Link
                    href={historyHref(user.id, f.kind)}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={`flex h-9 items-center rounded-md px-3 font-medium no-underline sm:h-8 ${
                      active ? "bg-sidebar-active text-brand-dark" : "text-muted hover:text-ink"
                    }`}
                  >
                    {f.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
      {/* No key: while other entries load, the current ones stay on screen. */}
      <Suspense fallback={<HistoryLoading />}>
        <HistoryEntries userId={user.id} kind={kind} fullHistory={fullHistory} />
      </Suspense>
    </section>
  );
}

async function HistoryEntries({
  userId,
  kind,
  fullHistory,
}: {
  userId: string;
  kind: HistoryKind;
  fullHistory: string;
}) {
  const result = await fetchUserHistory(userId, kind);

  if (!result.ok) {
    return (
      <p role="alert" className="border-y border-line py-4 text-sm text-danger-ink">
        The activity could not be loaded. Refresh the page to try again.
      </p>
    );
  }
  if (result.entries.length === 0) {
    return <p className="border-y border-line py-4 text-sm text-muted">{EMPTY_TEXT[kind]}</p>;
  }

  return (
    <div className="space-y-3">
      <HistoryList
        items={result.entries.map((e) => ({
          id: e.id,
          occurred_at: e.occurred_at,
          summary: e.summary,
          detail: e.detail,
          by: e.actor_type === "user" ? (e.actor_name ?? "A removed user") : "System",
        }))}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
        <p className="text-[13px] text-muted">
          {result.total > result.entries.length
            ? `Latest ${result.entries.length} of ${new Intl.NumberFormat("en").format(result.total)} entries`
            : `${result.total} ${result.total === 1 ? "entry" : "entries"}`}
        </p>
        <ChangeHistoryLink href={fullHistory} />
      </div>
    </div>
  );
}

// Same shape as the page header, so the page does not jump when the user loads.
function UserLoading() {
  return (
    <>
      <header className="space-y-1 px-4 pb-5 pt-6 lg:px-8 lg:pt-7">
        <nav aria-label="Breadcrumb" className="mb-2">
          <ol className="flex items-center gap-1 text-[13px] text-muted">
            <li className="flex items-center gap-1">
              <Link href="/admin/users" className="text-muted no-underline hover:text-ink">
                Users
              </Link>
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </li>
          </ol>
        </nav>
        <div aria-hidden className="h-7 w-48 animate-pulse rounded bg-surface" />
      </header>
      <PageBody>
        <div role="status" className="max-w-3xl space-y-3">
          <span className="sr-only">Loading user…</span>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} aria-hidden className="h-6 animate-pulse rounded bg-surface" />
          ))}
        </div>
      </PageBody>
    </>
  );
}

function HistoryLoading() {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Loading change history…</span>
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} aria-hidden className="h-6 animate-pulse rounded bg-surface" />
      ))}
    </div>
  );
}
