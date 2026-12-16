// The Users table (kickoff §7.4). Status and the password flag are shown in words, not
// colour alone (kickoff §8.3). Sortable columns are links, so sorting also lives in the URL.
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";

import { LocalDateTime } from "@/components/ui/local-date-time";
import {
  userListHref,
  type UserListQuery,
  type UserListRow,
  type UserSort,
} from "@/lib/users/list";

export function UsersTable({ rows, query }: { rows: UserListRow[]; query: UserListQuery }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[56rem] text-left text-sm">
        <caption className="sr-only">Users</caption>
        <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
          <tr>
            <SortHeader label="Name" sort="name" query={query} />
            <SortHeader label="Email" sort="email" query={query} />
            <th scope="col" className="px-3 py-2.5 font-medium">
              Role
            </th>
            <th scope="col" className="px-3 py-2.5 font-medium">
              Status
            </th>
            <SortHeader label="Last sign-in" sort="last_sign_in" query={query} />
            <SortHeader label="Created" sort="created" query={query} />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((u) => (
            <tr key={u.id} className="align-top">
              <td className="px-3 py-3 font-medium text-ink">{u.display_name}</td>
              <td className="px-3 py-3 text-muted">{u.email}</td>
              <td className="px-3 py-3 text-ink">{u.role_name ?? "No role"}</td>
              <td className="px-3 py-3">
                <div className="flex flex-wrap gap-1.5">
                  <StatusBadge status={u.status} />
                  {u.must_change_password && u.status === "active" && (
                    <span className="inline-flex items-center rounded-full border border-accent-warm/50 bg-accent/15 px-2 py-0.5 text-xs font-medium text-ink">
                      Password not yet changed
                    </span>
                  )}
                </div>
              </td>
              <td className="px-3 py-3 text-muted">
                {u.last_sign_in_at ? <LocalDateTime value={u.last_sign_in_at} /> : "Never"}
              </td>
              <td className="px-3 py-3 text-muted">
                <LocalDateTime value={u.created_at} dateOnly />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function StatusBadge({ status }: { status: UserListRow["status"] }) {
  return status === "active" ? (
    <span className="inline-flex items-center rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-hover">
      Active
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-medium text-muted">
      Deactivated
    </span>
  );
}

function SortHeader({
  label,
  sort,
  query,
}: {
  label: string;
  sort: UserSort;
  query: UserListQuery;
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
      className="px-3 py-2.5 font-medium"
    >
      <Link
        href={userListHref(query, { sort, desc: nextDesc, page: 1 })}
        className={`inline-flex items-center gap-1 hover:text-ink ${active ? "text-ink" : ""}`}
      >
        {label}
        {active && <Icon aria-hidden className="size-3.5" />}
        <span className="sr-only">
          {`, sort ${nextDesc ? (firstDesc ? "newest first" : "Z to A") : firstDesc ? "oldest first" : "A to Z"}`}
        </span>
      </Link>
    </th>
  );
}
