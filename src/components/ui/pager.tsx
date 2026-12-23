// "Rows per page", "Showing 26–50 of 1,284" and Previous / Page 2 of 52 / Next. Pages and
// the page size live in the URL.
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { PAGE_SIZES } from "@/lib/paging";

import { buttonClass } from "./button";
import { PageSizeSelect } from "./page-size-select";

export function Pager({
  label,
  noun,
  page,
  pageSize,
  total,
  capped = false,
  hrefFor,
  sizeHrefFor,
}: {
  /** Names the navigation for screen readers, e.g. "Users pages". */
  label: string;
  /** Singular and plural, e.g. ["user", "users"]. */
  noun: [string, string];
  page: number;
  pageSize: number;
  total: number;
  /** More match than can be shown: the total reads "1,000+". */
  capped?: boolean;
  hrefFor: (page: number) => string;
  /** The list at another page size, from page 1. Without it there is no size choice. */
  sizeHrefFor?: (size: number) => string;
}) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const fmt = new Intl.NumberFormat("en");
  const disabled = `${buttonClass.secondary} pointer-events-none opacity-50`;
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-3 pt-1">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {/* No choice to make when everything fits on the smallest page. */}
        {sizeHrefFor && (total > PAGE_SIZES[0] || pageSize !== PAGE_SIZES[1]) && (
          <PageSizeSelect
            value={pageSize}
            hrefs={PAGE_SIZES.map((size) => ({ size, href: sizeHrefFor(size) }))}
          />
        )}
        <p className="text-[13px] text-muted">
          Showing {fmt.format(from)}–{fmt.format(to)} of {fmt.format(total)}
          {capped ? "+" : ""} {total === 1 && !capped ? noun[0] : noun[1]}
        </p>
      </div>
      {lastPage > 1 && (
        <div className="flex items-center gap-2">
          {page > 1 ? (
            <Link href={hrefFor(page - 1)} className={buttonClass.secondary}>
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
            Page {fmt.format(page)} of {fmt.format(lastPage)}
          </span>
          {page < lastPage ? (
            <Link href={hrefFor(page + 1)} className={buttonClass.secondary}>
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
