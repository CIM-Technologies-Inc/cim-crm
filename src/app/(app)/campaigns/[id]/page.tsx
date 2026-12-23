import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { CampaignActions } from "@/components/campaigns/campaign-actions";
import { CampaignEditor } from "@/components/campaigns/campaign-editor";
import { CampaignPageStateProvider } from "@/components/campaigns/campaign-page-state";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { buttonClass } from "@/components/ui/button";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { StatusDot } from "@/components/ui/status-dot";
import { ViewOnlyTag } from "@/components/ui/view-only-tag";
import { MODULES, canSeeModule } from "@/config/modules";
import { getCurrentUser } from "@/lib/authorization/server";
import {
  fetchCampaign,
  fetchCampaignOptions,
  fetchCampaignOwners,
  type CampaignDetail,
} from "@/lib/campaigns/campaigns";
import {
  STATUS_LABEL,
  STATUS_TONE,
  formatCount,
  formatDate,
  formatMoney,
  type CampaignStatus,
} from "@/lib/campaigns/format";

export const metadata: Metadata = { title: "Campaign" };

const MODULE = MODULES.find((m) => m.key === "campaigns")!;
const BREADCRUMB = [{ label: "Campaigns", href: "/campaigns" }];

// One campaign (migration 23). The campaign's name is the page title, so the whole page
// loads inside <Suspense>. get_campaign returns it only to people who may see it, without
// the budget where they may not see it, and says what this person may do with it: the
// form and the buttons follow that, and the actions and the database check again.
type Props = PageProps<"/campaigns/[id]">;

export default function CampaignPage({ params }: Props) {
  return (
    <Suspense fallback={<CampaignLoading />}>
      <CampaignContent params={params} />
    </Suspense>
  );
}

async function CampaignContent({ params }: { params: Props["params"] }) {
  const user = await getCurrentUser();
  if (!canSeeModule(MODULE, user.permissions)) {
    return (
      <>
        <PageHeader title="Campaign" breadcrumb={BREADCRUMB} />
        <PageBody>
          <NoAccess />
        </PageBody>
      </>
    );
  }

  const { id } = await params;
  const result = await fetchCampaign(id);
  if (!result.ok) {
    const notFound = result.reason === "not_found";
    return (
      <>
        <PageHeader title={notFound ? "Campaign not found" : "Campaign"} breadcrumb={BREADCRUMB} />
        <PageBody>
          <div
            role={notFound ? undefined : "alert"}
            className="max-w-3xl space-y-3 border-y border-line py-6"
          >
            <p className="font-medium text-ink">
              {notFound
                ? "There is no campaign at this address that you can see."
                : "This campaign could not be loaded."}
            </p>
            <p className="text-sm text-muted">
              {notFound
                ? "The link may be wrong. Find the campaign in the Campaigns list."
                : "Refresh the page to try again. If it keeps happening, tell the system administrator."}
            </p>
            <Link href="/campaigns" className={buttonClass.secondary}>
              Back to Campaigns
            </Link>
          </div>
        </PageBody>
      </>
    );
  }

  const campaign = result.campaign;
  const [options, owners] = await Promise.all([
    campaign.can.edit ? fetchCampaignOptions() : null,
    campaign.can.edit && campaign.can.change_owner ? fetchCampaignOwners() : [],
  ]);
  const historyHref = user.permissions.includes("audit_logs.view")
    ? `/admin/change-history?${new URLSearchParams({ event: "campaigns", about: campaign.code })}`
    : null;

  return (
    <CampaignPageStateProvider>
      <PageHeader
        title={campaign.name}
        breadcrumb={BREADCRUMB}
        badge={
          <span className="text-sm text-muted">
            {campaign.code} ·{" "}
            <span className="text-ink">
              <StatusDot tone={STATUS_TONE[campaign.status]}>
                {STATUS_LABEL[campaign.status]}
              </StatusDot>
            </span>
          </span>
        }
        actions={
          <CampaignActions
            campaign={campaign}
            approver={user.permissions.includes("campaigns.approve")}
          />
        }
      />
      <PageBody>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-6">
            <Notices campaign={campaign} />
            {campaign.can.edit && options ? (
              <CampaignEditor campaign={campaign} options={options} owners={owners} />
            ) : (
              <CampaignSummary campaign={campaign} />
            )}
          </div>
          <aside className="space-y-6">
            <Facts campaign={campaign} />
            <Timeline campaign={campaign} historyHref={historyHref} />
          </aside>
        </div>
      </PageBody>
    </CampaignPageStateProvider>
  );
}

// ---------------------------------------------------------------------------------------
// Notices: a rejection's reason, the review, a cancellation's reason, and why it is
// read-only.
// ---------------------------------------------------------------------------------------
function Notices({ campaign }: { campaign: CampaignDetail }) {
  const last = campaign.history[campaign.history.length - 1];
  const rejected =
    campaign.status === "draft" && last?.from === "pending_approval" && last.to === "draft";
  return (
    <>
      {rejected && (
        <Notice tone="warn">
          <strong>Returned to draft</strong>
          {last.by && ` by ${last.by}`}. Reason: {last.note ?? "none given"}
        </Notice>
      )}
      {campaign.status === "cancelled" && (
        <Notice>
          <strong>Cancelled.</strong> Reason: {campaign.cancel_reason ?? "none given"}
        </Notice>
      )}
      {campaign.review && (
        <section aria-labelledby="review-heading" className="space-y-3">
          <h2
            id="review-heading"
            className="border-b border-line pb-2 font-heading text-base font-semibold text-ink"
          >
            Post-campaign review
          </h2>
          <dl className="divide-y divide-line-soft text-sm">
            {campaign.budget_visible && (
              <Row label="Actual spend">
                {formatMoney(campaign.review.actual_spend, campaign.currency?.code)}
                <span className="text-muted">
                  {" "}
                  of {formatMoney(campaign.budget_amount, campaign.currency?.code)}
                </span>
              </Row>
            )}
            <Row label="Actual leads">
              {formatCount(campaign.review.actual_leads)}
              <span className="text-muted"> of {formatCount(campaign.target_leads)} expected</span>
            </Row>
            <Row label="Results">
              <Paragraphs text={campaign.review.results} />
            </Row>
            <Row label="Learnings">
              <Paragraphs text={campaign.review.learnings} />
            </Row>
          </dl>
        </section>
      )}
      {!campaign.can.edit && campaign.status !== "closed" && campaign.status !== "cancelled" && (
        <ViewOnlyTag
          meaning={
            campaign.status === "pending_approval"
              ? "This campaign is waiting for approval. Your role can't change it while it waits."
              : "Your role can view this campaign but not change it."
          }
        />
      )}
    </>
  );
}

function Notice({ tone, children }: { tone?: "warn"; children: ReactNode }) {
  return (
    <p
      className={`rounded-lg border-l-4 px-3 py-2 text-sm text-ink ${
        tone === "warn" ? "border-status-warn bg-status-warn/10" : "border-line-strong bg-surface"
      }`}
    >
      {children}
    </p>
  );
}

// ---------------------------------------------------------------------------------------
// Read-only view, for people who can't edit this campaign now.
// ---------------------------------------------------------------------------------------
function CampaignSummary({ campaign }: { campaign: CampaignDetail }) {
  const names = (items: { name: string }[]) =>
    items.length ? items.map((i) => i.name).join(", ") : <Muted>None</Muted>;
  return (
    <div className="space-y-8">
      <SummarySection title="Details">
        <Row label="Brand">{campaign.brand?.name ?? <Muted>Not set</Muted>}</Row>
        <Row label="Campaign type">{campaign.campaign_type?.name ?? <Muted>Not set</Muted>}</Row>
        <Row label="Dates">
          {campaign.start_date ? (
            `${formatDate(campaign.start_date)} – ${formatDate(campaign.end_date)}`
          ) : (
            <Muted>Not set</Muted>
          )}
        </Row>
        <Row label="Objective">
          <Paragraphs text={campaign.objective} />
        </Row>
        <Row label="Target audience">
          <Paragraphs text={campaign.target_audience} />
        </Row>
      </SummarySection>
      <SummarySection title="Channels, industries and regions">
        <Row label="Channels">{names(campaign.channels)}</Row>
        <Row label="Industries">{names(campaign.industries)}</Row>
        <Row label="Regions">{names(campaign.regions)}</Row>
      </SummarySection>
      {campaign.budget_visible && (
        <SummarySection title="Budget">
          <Row label="Budget">
            <span className="tabular-nums">
              {formatMoney(campaign.budget_amount, campaign.currency?.code)}
            </span>
          </Row>
        </SummarySection>
      )}
      <SummarySection title="Expected results">
        <Row label="Leads">{formatCount(campaign.target_leads)}</Row>
        <Row label="MQLs">{formatCount(campaign.target_mqls)}</Row>
        <Row label="SQLs">{formatCount(campaign.target_sqls)}</Row>
        <Row label="Won deals">{formatCount(campaign.target_won_deals)}</Row>
        <Row label="Revenue">
          {campaign.target_revenue === null
            ? "—"
            : formatMoney(campaign.target_revenue, campaign.currency?.code)}
        </Row>
      </SummarySection>
    </div>
  );
}

function SummarySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="border-b border-line pb-2 font-heading text-base font-semibold text-ink">
        {title}
      </h2>
      <dl className="divide-y divide-line-soft text-sm">{children}</dl>
    </section>
  );
}

// ---------------------------------------------------------------------------------------
// Side panel: who and when, and the status timeline.
// ---------------------------------------------------------------------------------------
function Facts({ campaign }: { campaign: CampaignDetail }) {
  return (
    <section aria-label="About this campaign">
      <dl className="divide-y divide-line-soft border-y border-line text-sm">
        <Row label="Owner" narrow>
          {campaign.owner?.name ?? <Muted>A removed user</Muted>}
        </Row>
        <Row label="Created" narrow>
          <LocalDateTime value={campaign.created_at} dateOnly />
          {campaign.created_by && <Muted> by {campaign.created_by.name}</Muted>}
        </Row>
        <Row label="Last changed" narrow>
          <LocalDateTime value={campaign.updated_at} />
        </Row>
      </dl>
    </section>
  );
}

function stepLabel(from: CampaignStatus | null, to: CampaignStatus): string {
  if (from === null) return "Created as a draft";
  if (to === "pending_approval") return "Submitted for approval";
  if (to === "approved") return from === "draft" ? "Approved on submission" : "Approved";
  if (to === "draft") return "Rejected, back to draft";
  if (to === "closed") return "Closed";
  return "Cancelled";
}

function Timeline({
  campaign,
  historyHref,
}: {
  campaign: CampaignDetail;
  historyHref: string | null;
}) {
  return (
    <section aria-labelledby="timeline-heading" className="space-y-3">
      <h2 id="timeline-heading" className="font-heading text-base font-semibold text-ink">
        Status timeline
      </h2>
      <ol className="space-y-4 border-l border-line pl-4">
        {[...campaign.history].reverse().map((h, i) => (
          <li key={`${h.at}-${i}`} className="relative text-sm">
            <span
              aria-hidden="true"
              className="absolute -left-[1.3rem] top-1.5 size-2 rounded-full bg-line-strong"
            />
            <p className="font-medium text-ink">{stepLabel(h.from, h.to)}</p>
            <p className="text-[13px] text-muted">
              <LocalDateTime value={h.at} />
              {h.by && ` · ${h.by}`}
            </p>
            {h.note && <p className="mt-1 whitespace-pre-line text-ink/80">{h.note}</p>}
          </li>
        ))}
      </ol>
      {historyHref && (
        <Link
          href={historyHref}
          className="inline-flex items-center gap-1 text-[13px] text-brand underline-offset-2 hover:underline"
        >
          Every change in Change History
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </Link>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------------------
function Row({
  label,
  narrow = false,
  children,
}: {
  label: string;
  narrow?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`grid gap-0.5 py-2.5 ${narrow ? "grid-cols-[6.5rem_1fr] gap-3" : "sm:grid-cols-[10rem_1fr] sm:gap-4"}`}
    >
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{children}</dd>
    </div>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="text-muted">{children}</span>;
}

function Paragraphs({ text }: { text: string | null }) {
  if (!text) return <Muted>Not set</Muted>;
  return <span className="whitespace-pre-line">{text}</span>;
}

function CampaignLoading() {
  return (
    <>
      <header className="space-y-1 px-4 pb-5 pt-6 lg:px-8 lg:pt-7">
        <nav aria-label="Breadcrumb" className="mb-2">
          <ol className="flex items-center gap-1 text-[13px] text-muted">
            <li className="flex items-center gap-1">
              <Link href="/campaigns" className="text-muted no-underline hover:text-ink">
                Campaigns
              </Link>
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </li>
          </ol>
        </nav>
        <div aria-hidden className="h-7 w-64 animate-pulse rounded bg-surface" />
      </header>
      <PageBody>
        <div role="status" className="max-w-3xl space-y-3">
          <span className="sr-only">Loading campaign…</span>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} aria-hidden className="h-6 animate-pulse rounded bg-surface" />
          ))}
        </div>
      </PageBody>
    </>
  );
}
