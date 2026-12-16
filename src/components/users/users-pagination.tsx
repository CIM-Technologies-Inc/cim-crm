// "Showing 26–50 of 120" with Previous / Next links. Pages live in the URL.
import Link from "next/link";

import { USERS_PAGE_SIZE, userListHref, type UserListQuery } from "@/lib/users/list";

const linkClass =
  "rounded-lg border border-line-strong bg-card px-3 py-1.5 text-sm font-medium text-ink hover:bg-surface";

export function UsersPagination({ query, total }: { query: UserListQuery; total: number }) {
  const lastPage = Math.max(1, Math.ceil(total / USERS_PAGE_SIZE));
  const from = (query.page - 1) * USERS_PAGE_SIZE + 1;
  const to = Math.min(query.page * USERS_PAGE_SIZE, total);
  return (
    <nav
      aria-label="Users pages"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-3 pt-3"
    >
      <p className="text-sm text-muted">
        Showing {from}–{to} of {total} {total === 1 ? "user" : "users"}
      </p>
      {lastPage > 1 && (
        <div className="flex items-center gap-2">
          {query.page > 1 && (
            <Link href={userListHref(query, { page: query.page - 1 })} className={linkClass}>
              Previous
            </Link>
          )}
          <span className="text-sm text-muted">
            Page {query.page} of {lastPage}
          </span>
          {query.page < lastPage && (
            <Link href={userListHref(query, { page: query.page + 1 })} className={linkClass}>
              Next
            </Link>
          )}
        </div>
      )}
    </nav>
  );
}
