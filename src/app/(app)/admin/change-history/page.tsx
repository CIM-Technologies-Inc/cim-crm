import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AuditTable } from "@/components/audit/audit-table";
import { AuditToolbar } from "@/components/audit/audit-toolbar";
import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { FILL, ListPage, PageBody, PageHeader } from "@/components/shell/page-header";
import { Pager } from "@/components/ui/pager";
import { MODULES } from "@/config/modules";
import {
  AUDIT_CAP,
  AUDIT_DEFAULT_DAYS,
  auditDatesHref,
  auditHref,
  fetchAuditLogs,
  hasFilters,
  parseAuditQuery,
  type AuditQuery,
} from "@/lib/audit/list";
import { can } from "@/lib/authorization/server";

export const metadata: Metadata = { title: "Change History" };

const PAGE = MODULES.find((m) => m.key === "admin_change_history")!;

// Change History (kickoff §7.6): search every recorded change and sign-in event by date,
// event, the user it is about and who did it. The title shows at once; the permission
// check and the search run inside <Suspense>. list_audit_logs checks audit_logs.view again.
export default function ChangeHistoryPage({ searchParams }: PageProps<"/admin/change-history">) {
  return (
    <ListPage>
      <PageHeader title={PAGE.label} />
      <PageBody fill>
        <Suspense fallback={<ContentLoading label="Loading change history…" rows={8} />}>
          <Content searchParams={searchParams} />
        </Suspense>
      </PageBody>
    </ListPage>
  );
}

async function Content({
  searchParams,
}: {
  searchParams: PageProps<"/admin/change-history">["searchParams"];
}) {
  if (!(await can("audit_logs.view"))) return <NoAccess />;
  const query = parseAuditQuery(await searchParams);
  return (
    <div className={`space-y-4 ${FILL}`}>
      <AuditToolbar query={query} />
      <DateRangeNote query={query} />
      {/* A new key per search shows the loading state while the next results load. */}
      <Suspense key={auditHref(query)} fallback={<ResultsLoading />}>
        <Results query={query} />
      </Suspense>
    </div>
  );
}

async function Results({ query }: { query: AuditQuery }) {
  const result = await fetchAuditLogs(query);

  if (!result.ok) {
    return result.reason === "dates" ? (
      <p role="alert" className="border-y border-line py-6 text-sm text-danger-ink">
        The From date is after the To date. Change one of them and search again.
      </p>
    ) : (
      <div role="alert" className="space-y-1 border-y border-line py-6">
        <p className="font-medium text-danger-ink">The change history could not be loaded.</p>
        <p className="text-sm text-muted">
          Refresh the page to try again. If it keeps happening, tell the system administrator.
        </p>
      </div>
    );
  }

  if (result.rows.length === 0) {
    const filtered = hasFilters(query);
    const [message, href, action] =
      query.page > 1
        ? ["This page is empty.", auditHref(query, { page: 1 }), "Go to the first page"]
        : filtered
          ? [
              "Nothing matches this search.",
              auditHref(query, {
                from: "",
                to: "",
                allDates: false,
                defaultRange: true,
                event: "",
                about: "",
                actor: "",
                page: 1,
              }),
              "Clear filters",
            ]
          : query.defaultRange
            ? [
                `Nothing was recorded in the last ${AUDIT_DEFAULT_DAYS} days.`,
                auditDatesHref(query, true),
                "Show all dates",
              ]
            : ["Nothing has been recorded yet.", null, null];
    return (
      <div className="space-y-2 border-y border-line py-10 text-center">
        <p className="font-medium text-ink">{message}</p>
        {href && (
          <Link href={href} className={LINK}>
            {action}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${FILL}`}>
      <AuditTable rows={result.rows} />
      <Pager
        label="Change history pages"
        noun={["entry", "entries"]}
        page={query.page}
        pageSize={query.size}
        total={result.total}
        capped={result.capped}
        hrefFor={(page) => auditHref(query, { page })}
        sizeHrefFor={(size) => auditHref(query, { size, page: 1 })}
      />
      {result.capped && (
        <p className="text-[13px] text-muted">
          More than {AUDIT_CAP.toLocaleString("en")} entries match. Narrow the dates or filters to
          see older ones.
        </p>
      )}
    </div>
  );
}

const LINK = "text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover";

/** Says which dates are shown, with a link to switch between the last 30 days and all dates. */
function DateRangeNote({ query }: { query: AuditQuery }) {
  if (!query.defaultRange && !query.allDates) return null;
  return (
    <p className="text-[13px] text-muted">
      {query.defaultRange ? `Showing the last ${AUDIT_DEFAULT_DAYS} days. ` : "Showing all dates. "}
      <Link href={auditDatesHref(query, query.defaultRange)} className={LINK}>
        {query.defaultRange ? "Show all dates" : `Show the last ${AUDIT_DEFAULT_DAYS} days`}
      </Link>
    </p>
  );
}

function ResultsLoading() {
  return (
    <div role="status" className="space-y-3 border-y border-line py-4">
      <span className="sr-only">Searching…</span>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} aria-hidden className="h-6 animate-pulse rounded bg-surface" />
      ))}
    </div>
  );
}
