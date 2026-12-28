// The Users list (kickoff §7.4, v2 UI). Wide screens: a table with sortable columns (links,
// so sorting lives in the URL). Phones: one compact row per user instead of a table that
// scrolls sideways. Each user links to their page.
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";

import { ListScroll, STICKY_HEAD } from "@/components/shell/page-header";
import { LocalDateTime } from "@/components/ui/local-date-time";
import {
  userListHref,
  type UserListQuery,
  type UserListRow,
  type UserSort,
} from "@/lib/users/list";

import { Avatar, LastSignIn, UserStatusDot as Status } from "./user-bits";

export function UsersTable({ rows, query }: { rows: UserListRow[]; query: UserListQuery }) {
  return (
    <>
      {/* Phones */}
      <ul className="divide-y divide-line-soft border-y border-line md:hidden">
        {rows.map((u) => (
          <li key={u.id}>
            <Link
              href={`/admin/users/${u.id}`}
              className="flex gap-3 px-1 py-3 no-underline hover:bg-surface/60"
            >
              <Avatar name={u.display_name} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <p className="min-w-0 truncate font-semibold text-ink">{u.display_name}</p>
                  <p className="ml-auto shrink-0 text-xs text-muted">
                    <LastSignIn value={u.last_sign_in_at} />
                  </p>
                </div>
                <p className="truncate text-[13px] text-muted">{u.email}</p>
                {u.position && u.position !== u.role_name && (
                  <p className="truncate text-[13px] text-ink/80">{u.position}</p>
                )}
                <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px] text-ink/80">
                  <span>{u.role_name ?? "No role"}</span>
                  <Status user={u} />
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ul>

      {/* Tablets and wider */}
      <ListScroll>
        <table className="w-full min-w-[54rem] border-separate border-spacing-0 text-left text-sm">
          <caption className="sr-only">Users</caption>
          <thead className="text-xs text-muted">
            <tr>
              <SortHeader label="Name" sort="name" query={query} className="w-[32%]" />
              <th
                scope="col"
                className={`border-b border-line px-3 py-2.5 font-medium ${STICKY_HEAD}`}
              >
                Position
              </th>
              <th
                scope="col"
                className={`border-b border-line px-3 py-2.5 font-medium ${STICKY_HEAD}`}
              >
                Role
              </th>
              <th
                scope="col"
                className={`border-b border-line px-3 py-2.5 font-medium ${STICKY_HEAD}`}
              >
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
                      <Link
                        href={`/admin/users/${u.id}`}
                        className="block truncate font-medium text-ink no-underline hover:text-brand hover:underline"
                      >
                        {u.display_name}
                      </Link>
                      <p className="truncate text-[13px] text-muted">{u.email}</p>
                    </div>
                  </div>
                </td>
                <td className="border-b border-line-soft px-3 py-2.5 text-ink">
                  {u.position ?? "—"}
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
      </ListScroll>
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
      className={`border-b border-line px-3 py-2.5 font-medium ${STICKY_HEAD} ${className}`}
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
