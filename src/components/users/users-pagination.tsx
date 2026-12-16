// "Showing 26–50 of 120" with Previous / Next. Pages live in the URL.
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { buttonClass } from "@/components/ui/button";
import { USERS_PAGE_SIZE, userListHref, type UserListQuery } from "@/lib/users/list";

export function UsersPagination({ query, total }: { query: UserListQuery; total: number }) {
  const lastPage = Math.max(1, Math.ceil(total / USERS_PAGE_SIZE));
  const from = (query.page - 1) * USERS_PAGE_SIZE + 1;
  const to = Math.min(query.page * USERS_PAGE_SIZE, total);
  const disabled = `${buttonClass.secondary} pointer-events-none opacity-50`;
  return (
    <nav
      aria-label="Users pages"
      className="flex flex-wrap items-center justify-between gap-3 pt-1"
    >
      <p className="text-[13px] text-muted">
        Showing {from}–{to} of {total} {total === 1 ? "user" : "users"}
      </p>
      {lastPage > 1 && (
        <div className="flex items-center gap-2">
          {query.page > 1 ? (
            <Link
              href={userListHref(query, { page: query.page - 1 })}
              className={buttonClass.secondary}
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
              Previous
            </Link>
          ) : (
            <span aria-disabled="true" className={disabled}>
              <ChevronLeft aria-hidden="true" className="size-4" />
              Previous
            </span>
          )}
          <span className="px-1 text-[13px] text-muted">
            {query.page} / {lastPage}
          </span>
          {query.page < lastPage ? (
            <Link
              href={userListHref(query, { page: query.page + 1 })}
              className={buttonClass.secondary}
            >
              Next
              <ChevronRight aria-hidden="true" className="size-4" />
            </Link>
          ) : (
            <span aria-disabled="true" className={disabled}>
              Next
              <ChevronRight aria-hidden="true" className="size-4" />
            </span>
          )}
        </div>
      )}
    </nav>
  );
}
