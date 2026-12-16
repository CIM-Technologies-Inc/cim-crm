import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AuditTable } from "@/components/audit/audit-table";
import { AuditToolbar } from "@/components/audit/audit-toolbar";
import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { Pager } from "@/components/ui/pager";
import { MODULES } from "@/config/modules";
import {
  AUDIT_PAGE_SIZE,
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
    <>
      <PageHeader title={PAGE.label} description={PAGE.description} />
      <PageBody>
        <Suspense fallback={<ContentLoading label="Loading change history…" rows={8} />}>
          <Content searchParams={searchParams} />
        </Suspense>
      </PageBody>
    </>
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
    <div className="space-y-4">
      <AuditToolbar query={query} />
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
    return (
      <div className="space-y-2 border-y border-line py-10 text-center">
        <p className="font-medium text-ink">
          {filtered
            ? "Nothing matches this search."
            : query.page > 1
              ? "This page is empty."
              : "Nothing has been recorded yet."}
        </p>
        {(filtered || query.page > 1) && (
          <Link
            href={filtered ? "/admin/change-history" : auditHref(query, { page: 1 })}
            className="text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover"
          >
            {filtered ? "Clear the search" : "Go to the first page"}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <AuditTable rows={result.rows} />
      <Pager
        label="Change history pages"
        noun={["entry", "entries"]}
        page={query.page}
        pageSize={AUDIT_PAGE_SIZE}
        total={result.total}
        hrefFor={(page) => auditHref(query, { page })}
      />
    </div>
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
