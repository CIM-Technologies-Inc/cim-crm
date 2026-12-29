import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Plus } from "lucide-react";

import {
  CampaignPagination,
  CampaignTable,
  CampaignToolbar,
} from "@/components/campaigns/campaign-list";
import { TemplateList } from "@/components/campaigns/campaign-copy";
import { ContentLoading } from "@/components/shell/content-loading";
import { NoAccess } from "@/components/shell/no-access";
import { FILL, ListPage, PageBody, PageHeader } from "@/components/shell/page-header";
import { buttonClass } from "@/components/ui/button";
import { TabLinks } from "@/components/ui/tabs";
import { MODULES, canSeeModule } from "@/config/modules";
import { can, getCurrentUser } from "@/lib/authorization/server";
import {
  campaignListHref,
  fetchCampaignList,
  fetchCampaignOptions,
  fetchCampaignOwners,
  fetchCampaignTemplates,
  fetchWaitingCount,
  parseCampaignListQuery,
  type CampaignListQuery,
} from "@/lib/campaigns/campaigns";

export const metadata: Metadata = { title: "Campaigns" };

const PAGE = MODULES.find((m) => m.key === "campaigns")!;

// The Campaigns list (migration 23). The title shows at once; the permission check and the
// data load inside <Suspense>. list_campaigns checks again in the database and returns only
// the campaigns this person may see (everyone's, or only their own), with budgets left out
// where they may not see them.
export default function CampaignsPage({ searchParams }: PageProps<"/campaigns">) {
  return (
    <ListPage>
      <PageHeader
        title={PAGE.label}
        actions={
          <Suspense fallback={null}>
            <NewCampaignButton />
          </Suspense>
        }
      />
      <PageBody fill>
        <Suspense fallback={<ContentLoading label="Loading campaigns…" rows={6} />}>
          <CampaignsContent searchParams={searchParams} />
        </Suspense>
      </PageBody>
    </ListPage>
  );
}

async function NewCampaignButton() {
  if (!(await can("campaigns.create"))) return null;
  return (
    <Link href="/campaigns/new" className={buttonClass.primary}>
      <Plus aria-hidden className="size-4" />
      New campaign
    </Link>
  );
}

async function CampaignsContent({
  searchParams,
}: {
  searchParams: PageProps<"/campaigns">["searchParams"];
}) {
  const user = await getCurrentUser();
  if (!canSeeModule(PAGE, user.permissions)) return <NoAccess />;

  const canApprove = user.permissions.includes("campaigns.approve");
  const canFilterOwner = user.permissions.includes("campaigns.update");
  // Templates tab (migration 35): for people who keep templates.
  const canTemplates = user.permissions.includes("campaigns.duplicate");
  const raw = await searchParams;
  const params = parseCampaignListQuery(raw);
  const query: CampaignListQuery = { ...params, waiting: canApprove && params.waiting };

  if (canTemplates && raw.view === "templates") {
    const [templates, waitingCount] = await Promise.all([
      fetchCampaignTemplates(true),
      canApprove ? fetchWaitingCount() : Promise.resolve(0),
    ]);
    return (
      <div className={`space-y-4 ${FILL}`}>
        <Tabs
          query={query}
          waitingCount={waitingCount}
          canApprove={canApprove}
          canTemplates
          templates
        />
        {templates ? (
          <TemplateList templates={templates} />
        ) : (
          <div role="alert" className="space-y-1 border-y border-line py-6">
            <p className="font-medium text-danger-ink">The templates could not be loaded.</p>
            <p className="text-sm text-muted">
              Refresh the page to try again. If it keeps happening, tell the system administrator.
            </p>
          </div>
        )}
      </div>
    );
  }

  const [options, owners, waitingCount] = await Promise.all([
    fetchCampaignOptions(),
    canFilterOwner ? fetchCampaignOwners() : Promise.resolve([]),
    canApprove ? fetchWaitingCount() : Promise.resolve(0),
  ]);

  return (
    <div className={`space-y-4 ${FILL}`}>
      {(canApprove || canTemplates) && (
        <Tabs
          query={query}
          waitingCount={waitingCount}
          canApprove={canApprove}
          canTemplates={canTemplates}
          templates={false}
        />
      )}
      <CampaignToolbar query={query} brands={options.brands} owners={owners} />
      {/* A new key per search shows the loading state while the next results load. */}
      <Suspense key={campaignListHref(query, {})} fallback={<ResultsLoading />}>
        <CampaignResults query={query} />
      </Suspense>
    </div>
  );
}

function Tabs({
  query,
  waitingCount,
  canApprove,
  canTemplates,
  templates,
}: {
  query: CampaignListQuery;
  waitingCount: number;
  canApprove: boolean;
  canTemplates: boolean;
  /** The Templates tab is open. */
  templates: boolean;
}) {
  const base = { ...query, status: null, page: 1 };
  const tabs = [
    {
      label: "All campaigns",
      href: campaignListHref(base, { waiting: false }),
      active: !templates && !query.waiting,
    },
    ...(canApprove
      ? [
          {
            label: `Waiting for my approval (${waitingCount})`,
            href: campaignListHref(base, { waiting: true }),
            active: !templates && query.waiting,
          },
        ]
      : []),
    ...(canTemplates
      ? [{ label: "Templates", href: "/campaigns?view=templates", active: templates }]
      : []),
  ];
  return <TabLinks label="Campaign views" tabs={tabs} />;
}

async function CampaignResults({ query }: { query: CampaignListQuery }) {
  const result = await fetchCampaignList(query);

  if (!result.ok) {
    return (
      <div role="alert" className="space-y-1 border-y border-line py-6">
        <p className="font-medium text-danger-ink">The campaign list could not be loaded.</p>
        <p className="text-sm text-muted">
          Refresh the page to try again. If it keeps happening, tell the system administrator.
        </p>
      </div>
    );
  }

  if (result.rows.length === 0) {
    const filtered = Boolean(query.search || query.status || query.brandId || query.ownerId);
    return (
      <div className="space-y-2 border-y border-line py-10 text-center">
        <p className="font-medium text-ink">
          {filtered
            ? "No campaigns match your search."
            : query.page > 1
              ? "This page is empty."
              : query.waiting
                ? "Nothing is waiting for your approval."
                : "There are no campaigns yet."}
        </p>
        {(filtered || query.page > 1) && (
          <Link
            href={campaignListHref(
              query,
              filtered
                ? { search: "", status: null, brandId: null, ownerId: null, page: 1 }
                : { page: 1 },
            )}
            className="text-sm font-medium text-brand underline underline-offset-2 hover:text-brand-hover"
          >
            {filtered ? "Clear filters" : "Go to the first page"}
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${FILL}`}>
      <CampaignTable rows={result.rows} />
      <CampaignPagination query={query} total={result.total} />
    </div>
  );
}

function ResultsLoading() {
  return (
    <div role="status" className="space-y-3 border-y border-line py-4">
      <span className="sr-only">Loading campaigns…</span>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} aria-hidden className="h-6 animate-pulse rounded bg-surface" />
      ))}
    </div>
  );
}
