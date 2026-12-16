// The top of every signed-in page: an optional breadcrumb, the title, a one-line
// description, an optional badge, and the page's main actions on the right.
// The look is flat (v2 UI direction, 2026-12-16): content sits on white, separated by thin
// lines, with no cards inside cards.
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export interface Crumb {
  label: string;
  href: string;
}

export function PageHeader({
  title,
  description,
  badge,
  actions,
  breadcrumb,
}: {
  title: string;
  description?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  /** Parent pages, nearest last. The current page (the title) is added at the end. */
  breadcrumb?: Crumb[];
}) {
  return (
    <header className="flex flex-wrap items-end gap-x-4 gap-y-3 px-4 pb-5 pt-6 lg:px-8 lg:pt-7">
      <div className="min-w-0 flex-1 space-y-1">
        {breadcrumb && (
          <nav aria-label="Breadcrumb" className="mb-2">
            <ol className="flex flex-wrap items-center gap-1 text-[13px] text-muted">
              {breadcrumb.map((c) => (
                <li key={c.href} className="flex items-center gap-1">
                  <Link href={c.href} className="text-muted no-underline hover:text-ink">
                    {c.label}
                  </Link>
                  <ChevronRight aria-hidden="true" className="size-3.5" />
                </li>
              ))}
              <li aria-current="page" className="text-ink">
                {title}
              </li>
            </ol>
          </nav>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-heading text-[22px] font-semibold leading-tight text-ink lg:text-2xl">
            {title}
          </h1>
          {badge}
        </div>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The padded area under the page header. */
export function PageBody({ children }: { children: ReactNode }) {
  return <div className="space-y-5 px-4 pb-8 lg:px-8">{children}</div>;
}
