import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { CalendarDays, ChevronRight, Layers, Tag, Wallet, type LucideIcon } from "lucide-react";

import { CampaignActions } from "@/components/campaigns/campaign-actions";
import { CampaignEditor } from "@/components/campaigns/campaign-editor";
import { CampaignLinks } from "@/components/campaigns/campaign-links";
import { CampaignPageStateProvider } from "@/components/campaigns/campaign-page-state";
import { CampaignResults } from "@/components/campaigns/campaign-results";
import { CampaignSpend } from "@/components/campaigns/campaign-spend";
import { CampaignTabs } from "@/components/campaigns/campaign-tabs";
import { NoAccess } from "@/components/shell/no-access";
import { PageBody, PageHeader } from "@/components/shell/page-header";
import { ChangeHistoryLink } from "@/components/ui/change-history-link";
import { buttonClass } from "@/components/ui/button";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { ShowEarlier } from "@/components/campaigns/show-earlier";
import { StatusPill } from "@/components/ui/status-dot";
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
  SPEND_LEVEL_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  formatCount,
  formatDate,
  formatMoney,
  spendLevel,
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
    campaign.can.edit || campaign.can.record_spend || campaign.can.manage_links
      ? fetchCampaignOptions()
      : null,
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
          <span className="inline-flex items-center gap-2 text-sm text-muted">
            {campaign.code}
            <StatusPill tone={STATUS_TONE[campaign.status]}>
              {STATUS_LABEL[campaign.status]}
            </StatusPill>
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
        <div className="max-w-5xl space-y-5">
          <Facts campaign={campaign} />
          <Notices campaign={campaign} />
          <CampaignTabs
            tabs={[
              {
                key: "details",
                label: "Details",
                content:
                  campaign.can.edit && options ? (
                    <CampaignEditor campaign={campaign} options={options} owners={owners} />
                  ) : (
                    <CampaignSummary campaign={campaign} />
                  ),
              },
              ...(campaign.spend
                ? [
                    {
                      key: "spend",
                      label: "Spend",
                      content: (
                        <CampaignSpend
                          campaign={campaign}
                          spend={campaign.spend}
                          categories={options?.expenseCategories ?? []}
                        />
                      ),
                    },
                  ]
                : []),
              ...(campaign.results &&
              (campaign.status === "approved" ||
                campaign.status === "closed" ||
                campaign.results.entries > 0)
                ? [
                    {
                      key: "results",
                      label: "Results",
                      content: <CampaignResults campaign={campaign} results={campaign.results} />,
                    },
                  ]
                : []),
              ...(campaign.links
                ? [
                    {
                      key: "links",
                      label: `Links (${campaign.links.filter((l) => l.status === "active").length})`,
                      content: (
                        <CampaignLinks
                          campaign={campaign}
                          links={campaign.links}
                          channels={campaign.channels.map((c) => ({
                            id: c.id,
                            name: c.name,
                            code: options?.channels.find((o) => o.id === c.id)?.code ?? null,
                          }))}
                          mediums={options?.linkMediums ?? []}
                        />
                      ),
                    },
                  ]
                : []),
              {
                key: "timeline",
                label: `Timeline (${campaign.history.length})`,
                content: <Timeline campaign={campaign} historyHref={historyHref} />,
              },
            ]}
          />
        </div>
      </PageBody>
    </CampaignPageStateProvider>
  );
}

// ---------------------------------------------------------------------------------------
// Who and when in one line under the title, with the View only tag at the end.
// ---------------------------------------------------------------------------------------
function Facts({ campaign }: { campaign: CampaignDetail }) {
  const viewOnly =
    !campaign.can.edit && campaign.status !== "closed" && campaign.status !== "cancelled";
  return (
    <div className="-mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted">
      <p>
        Owner: <span className="text-ink">{campaign.owner?.name ?? "a removed user"}</span>
        <span aria-hidden="true"> · </span>
        <span className="sr-only">. </span>
        Created <LocalDateTime value={campaign.created_at} dateOnly />
        {campaign.created_by && ` by ${campaign.created_by.name}`}
        <span aria-hidden="true"> · </span>
        <span className="sr-only">. </span>
        Last changed <LocalDateTime value={campaign.updated_at} />
      </p>
      {viewOnly && (
        <ViewOnlyTag
          meaning={
            campaign.status === "pending_approval"
              ? "This campaign is waiting for approval. Your role can't change it while it waits."
              : "Your role can view this campaign but not change it."
          }
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// Notices: a rejection's reason, a cancellation's reason, and the spend alert (90% of the
// budget, or over it) while the campaign runs. On screen only: the system sends no email.
// ---------------------------------------------------------------------------------------
function Notices({ campaign }: { campaign: CampaignDetail }) {
  const last = campaign.history[campaign.history.length - 1];
  const rejected =
    campaign.status === "draft" && last?.from === "pending_approval" && last.to === "draft";
  const level =
    campaign.status === "approved" && campaign.spend
      ? spendLevel(
          campaign.budget_amount,
          Number(campaign.spend.committed) + Number(campaign.spend.actual),
        )
      : null;
  return (
    <>
      {(level === "near" || level === "over") && (
        <Notice tone={level === "over" ? "danger" : "warn"}>
          <strong>{SPEND_LEVEL_LABEL[level]}.</strong> See the Spend tab for the costs.
        </Notice>
      )}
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
    </>
  );
}

function Notice({ tone, children }: { tone?: "warn" | "danger"; children: ReactNode }) {
  return (
    <p
      className={`rounded-lg border-l-4 px-3 py-2 text-sm text-ink ${
        tone === "warn"
          ? "border-status-warn bg-status-warn/10"
          : tone === "danger"
            ? "border-danger bg-danger-soft"
            : "border-line-strong bg-surface"
      }`}
    >
      {children}
    </p>
  );
}

// ---------------------------------------------------------------------------------------
// Read-only view: key facts as tiles, the expected (and actual) results as one strip of
// numbers, and the text beside the channels, industries and regions. Fits one screen.
// ---------------------------------------------------------------------------------------
function daysBetween(start: string, end: string | null): number | null {
  if (!end) return null;
  const ms = new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime();
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) + 1 : null;
}

function CampaignSummary({ campaign }: { campaign: CampaignDetail }) {
  const currency = campaign.currency?.code;
  const days = campaign.start_date ? daysBetween(campaign.start_date, campaign.end_date) : null;
  const review = campaign.review;
  const count = (value: number | null) => (value === null ? null : formatCount(value));

  return (
    <div className="space-y-4">
      {/* Key facts */}
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon={CalendarDays} label="Dates">
          {campaign.start_date
            ? `${formatDate(campaign.start_date)} – ${formatDate(campaign.end_date)}`
            : null}
          {days !== null && (
            <span className="block text-[13px] font-normal text-muted">
              {days} {days === 1 ? "day" : "days"}
            </span>
          )}
        </Tile>
        <Tile icon={Tag} label="Brand">
          {campaign.brand?.name ?? null}
        </Tile>
        <Tile icon={Layers} label="Campaign type">
          {campaign.campaign_type?.name ?? null}
        </Tile>
        {campaign.budget_visible && (
          <Tile icon={Wallet} label={review ? "Spent" : "Budget"}>
            {review
              ? formatMoney(review.actual_spend, currency)
              : campaign.budget_amount === null
                ? null
                : formatMoney(campaign.budget_amount, currency)}
            {review && campaign.budget_amount !== null && (
              <span className="block text-[13px] font-normal text-muted">
                of {formatMoney(campaign.budget_amount, currency)} budget
              </span>
            )}
          </Tile>
        )}
      </dl>

      {/* Results */}
      <section aria-labelledby="results-heading" className="rounded-lg border border-line p-4">
        <h2 id="results-heading" className="mb-3 text-[13px] font-medium text-muted">
          {review ? "Results" : "Expected results"}
        </h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5">
          <Stat
            label="Leads"
            value={review ? formatCount(review.actual_leads) : count(campaign.target_leads)}
          >
            {review && campaign.target_leads !== null && `of ${formatCount(campaign.target_leads)}`}
          </Stat>
          <Stat label="MQLs" value={count(campaign.target_mqls)} />
          <Stat label="SQLs" value={count(campaign.target_sqls)} />
          <Stat label="Won deals" value={count(campaign.target_won_deals)} />
          <Stat
            label="Revenue"
            value={
              campaign.target_revenue === null
                ? null
                : formatMoney(campaign.target_revenue, currency)
            }
          />
        </dl>
        {review && (
          <p className="mt-3 text-[13px] text-muted">
            MQLs, SQLs, won deals and revenue are the expected figures.
          </p>
        )}
      </section>

      {/* Text and tags */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4 rounded-lg border border-line p-4">
          <TextBlock label="Objective" text={campaign.objective} />
          <TextBlock label="Target audience" text={campaign.target_audience} />
          {review && <TextBlock label="What happened" text={review.results} />}
          {review && <TextBlock label="Learnings" text={review.learnings} />}
        </div>
        <div className="space-y-4 rounded-lg border border-line p-4">
          <Chips label="Channels" items={campaign.channels} />
          <Chips label="Industries" items={campaign.industries} />
          <Chips label="Regions" items={campaign.regions} />
        </div>
      </div>
    </div>
  );
}

function Tile({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  const empty = children === null || (Array.isArray(children) && children.every((c) => !c));
  return (
    <div className="flex items-start gap-3 rounded-lg border border-line p-4">
      <span
        aria-hidden="true"
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"
      >
        <Icon className="size-[18px]" />
      </span>
      <div className="min-w-0">
        <dt className="text-[13px] text-muted">{label}</dt>
        <dd className="break-words font-semibold text-ink">
          {empty ? <span className="font-normal text-muted">Not set</span> : children}
        </dd>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  children,
}: {
  label: string;
  value: string | null;
  children?: ReactNode;
}) {
  return (
    <div>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="font-heading text-xl font-semibold tabular-nums text-ink">
        {value ?? <span className="text-base font-normal text-muted">—</span>}
        {children && (
          <span className="ml-1 font-sans text-[13px] font-normal text-muted">{children}</span>
        )}
      </dd>
    </div>
  );
}

function TextBlock({ label, text }: { label: string; text: string | null }) {
  return (
    <div className="space-y-1">
      <h3 className="text-[13px] font-medium text-muted">{label}</h3>
      {text ? (
        <p className="whitespace-pre-line text-sm text-ink">{text}</p>
      ) : (
        <p className="text-sm text-muted">Not set</p>
      )}
    </div>
  );
}

function Chips({ label, items }: { label: string; items: { name: string }[] }) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-[13px] font-medium text-muted">{label}</h3>
      {items.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {items.map((i) => (
            <li key={i.name} className="rounded-full bg-surface px-2.5 py-0.5 text-[13px] text-ink">
              {i.name}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">None</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------
// The Timeline tab.
// ---------------------------------------------------------------------------------------
function stepLabel(from: CampaignStatus | null, to: CampaignStatus): string {
  if (from === null) return "Created as a draft";
  if (to === "pending_approval") return "Submitted for approval";
  if (to === "approved") return from === "draft" ? "Approved on submission" : "Approved";
  if (to === "draft") return "Rejected, back to draft";
  if (to === "closed") return "Closed";
  return "Cancelled";
}

/** Newest entries shown at once; the rest open with "Show N earlier". */
const TIMELINE_SHOWN = 5;

function Timeline({
  campaign,
  historyHref,
}: {
  campaign: CampaignDetail;
  historyHref: string | null;
}) {
  const entries = [...campaign.history].reverse();
  const recent = entries.slice(0, TIMELINE_SHOWN);
  const earlier = entries.slice(TIMELINE_SHOWN);
  const item = (h: (typeof entries)[number], i: number) => (
    <li key={`${h.at}-${i}`} className="relative text-sm">
      <span
        aria-hidden="true"
        className={`absolute -left-[1.3rem] top-1.5 size-2 rounded-full ${i === 0 ? "bg-brand" : "bg-line-strong"}`}
      />
      <p className="font-medium text-ink">{stepLabel(h.from, h.to)}</p>
      <p className="text-[13px] text-muted">
        <LocalDateTime value={h.at} />
        {h.by && ` · ${h.by}`}
      </p>
      {h.note && <p className="mt-1 whitespace-pre-line text-ink/80">{h.note}</p>}
    </li>
  );
  return (
    <section aria-label="Status timeline" className="max-w-2xl space-y-4">
      <ol className="space-y-4 border-l border-line pl-4">{recent.map(item)}</ol>
      {earlier.length > 0 && (
        <ShowEarlier count={earlier.length}>
          <ol
            start={TIMELINE_SHOWN + 1}
            className="-mt-4 space-y-4 border-l border-line pb-1 pl-4 pt-4"
          >
            {earlier.map((h, i) => item(h, i + TIMELINE_SHOWN))}
          </ol>
        </ShowEarlier>
      )}
      {historyHref && <ChangeHistoryLink href={historyHref} />}
    </section>
  );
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
