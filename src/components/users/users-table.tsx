// The Users list (kickoff §7.4, v2 UI). Wide screens: a table with sortable columns (links,
// so sorting lives in the URL). Phones: one compact row per user instead of a table that
// scrolls sideways. Status is a dot plus words, never colour alone (kickoff §8.3).
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";

import { LocalDateTime } from "@/components/ui/local-date-time";
import { StatusDot } from "@/components/ui/status-dot";
import {
  userListHref,
  type UserListQuery,
  type UserListRow,
  type UserSort,
} from "@/lib/users/list";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-active text-xs font-semibold text-brand-dark"
    >
      {initials(name)}
    </span>
  );
}

function Status({ user }: { user: UserListRow }) {
  if (user.status === "deactivated") return <StatusDot tone="off">Deactivated</StatusDot>;
  if (user.must_change_password) return <StatusDot tone="warn">Password not changed</StatusDot>;
  return <StatusDot tone="ok">Active</StatusDot>;
}

function LastSignIn({ value }: { value: string | null }) {
  return value ? <LocalDateTime value={value} /> : <>Never</>;
}

export function UsersTable({ rows, query }: { rows: UserListRow[]; query: UserListQuery }) {
  return (
    <>
      {/* Phones */}
      <ul className="divide-y divide-line-soft border-y border-line md:hidden">
        {rows.map((u) => (
          <li key={u.id} className="flex gap-3 px-1 py-3">
            <Avatar name={u.display_name} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <p className="min-w-0 truncate font-semibold text-ink">{u.display_name}</p>
                <p className="ml-auto shrink-0 text-xs text-muted">
                  <LastSignIn value={u.last_sign_in_at} />
                </p>
              </div>
              <p className="truncate text-[13px] text-muted">{u.email}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-ink/80">
                <span>{u.role_name ?? "No role"}</span>
                <span aria-hidden="true">·</span>
                <Status user={u} />
              </p>
            </div>
          </li>
        ))}
      </ul>

      {/* Tablets and wider */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[46rem] border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">Users</caption>
          <thead className="text-xs text-muted">
            <tr>
              <SortHeader label="Name" sort="name" query={query} className="w-[36%]" />
              <th scope="col" className="border-b border-line px-3 py-2.5 font-medium">
                Role
              </th>
              <th scope="col" className="border-b border-line px-3 py-2.5 font-medium">
                Status
              </th>
              <SortHeader label="Last sign-in" sort="last_sign_in" query={query} />
              <SortHeader label="Created" sort="created" query={query} />
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id} className="hover:bg-surface/60">
                <td className="border-b border-line-soft px-3 py-2.5">
                  <div className="flex items-center gap-3">
                    <Avatar name={u.display_name} />
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{u.display_name}</p>
                      <p className="truncate text-[13px] text-muted">{u.email}</p>
                    </div>
                  </div>
                </td>
                <td className="border-b border-line-soft px-3 py-2.5 text-ink">
                  {u.role_name ?? "No role"}
                </td>
                <td className="border-b border-line-soft px-3 py-2.5 text-ink">
                  <Status user={u} />
                </td>
                <td className="whitespace-nowrap border-b border-line-soft px-3 py-2.5 text-ink/80">
                  <LastSignIn value={u.last_sign_in_at} />
                </td>
                <td className="whitespace-nowrap border-b border-line-soft px-3 py-2.5 text-ink/80">
                  <LocalDateTime value={u.created_at} dateOnly />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function SortHeader({
  label,
  sort,
  query,
  className = "",
}: {
  label: string;
  sort: UserSort;
  query: UserListQuery;
  className?: string;
}) {
  const active = query.sort === sort;
  // First click: names A to Z, dates newest first. Clicking again reverses.
  const firstDesc = sort === "last_sign_in" || sort === "created";
  const nextDesc = active ? !query.desc : firstDesc;
  const Icon = query.desc ? ArrowDown : ArrowUp;
  return (
    <th
      scope="col"
      aria-sort={active ? (query.desc ? "descending" : "ascending") : undefined}
      className={`border-b border-line px-3 py-2.5 font-medium ${className}`}
    >
      <Link
        href={userListHref(query, { sort, desc: nextDesc, page: 1 })}
        className={`inline-flex items-center gap-1 no-underline hover:text-ink ${active ? "text-ink" : "text-muted"}`}
      >
        {label}
        {active && <Icon aria-hidden="true" className="size-3.5" />}
        <span className="sr-only">
          {`, sort ${nextDesc ? (firstDesc ? "newest first" : "Z to A") : firstDesc ? "oldest first" : "A to Z"}`}
        </span>
      </Link>
    </th>
  );
}
