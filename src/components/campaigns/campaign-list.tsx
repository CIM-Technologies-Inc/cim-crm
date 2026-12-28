// The Campaigns list: search and filters (a plain GET form, so the options live in the URL),
// and the results. Wide screens: a table. Phones: one compact row per campaign. The budget
// column shows only when at least one campaign's budget is visible to this person.
import Form from "next/form";
import Link from "next/link";
import { Search } from "lucide-react";
import type { ReactNode } from "react";

import { ListScroll, STICKY_HEAD } from "@/components/shell/page-header";
import { AutoSubmitSelect } from "@/components/users/auto-submit-select";
import { buttonClass } from "@/components/ui/button";
import { Pager } from "@/components/ui/pager";
import { controlClass } from "@/components/ui/select";
import { StatusDot } from "@/components/ui/status-dot";
import { DEFAULT_PAGE_SIZE } from "@/lib/paging";
import {
  campaignListHref,
  type CampaignListQuery,
  type CampaignListRow,
  type Choice,
  type NamedItem,
} from "@/lib/campaigns/campaigns";
import {
  CAMPAIGN_STATUSES,
  STATUS_LABEL,
  STATUS_TONE,
  formatDate,
  formatMoney,
  spendLevel,
  SPEND_LEVEL_LABEL,
} from "@/lib/campaigns/format";

export function CampaignToolbar({
  query,
  brands,
  owners,
}: {
  query: CampaignListQuery;
  brands: Choice[];
  /** Empty when this person cannot filter by owner. */
  owners: NamedItem[];
}) {
  const filtered = Boolean(query.search || query.status || query.brandId || query.ownerId);
  return (
    <Form
      action="/campaigns"
      role="search"
      aria-label="Search and filter campaigns"
      className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center"
    >
      {query.waiting && <input type="hidden" name="view" value="waiting" />}
      {query.size !== DEFAULT_PAGE_SIZE && <input type="hidden" name="size" value={query.size} />}
      <div className="relative col-span-2 sm:w-72 sm:flex-none">
        <label htmlFor="campaigns-q" className="sr-only">
          Search campaigns
        </label>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted"
        />
        <input
          id="campaigns-q"
          name="q"
          type="search"
          defaultValue={query.search}
          maxLength={100}
          placeholder="Search code or name"
          className={`${controlClass} pl-9`}
        />
      </div>
      {!query.waiting && (
        <div className="sm:w-48">
          <label htmlFor="campaigns-status" className="sr-only">
            Status
          </label>
          <AutoSubmitSelect id="campaigns-status" name="status" defaultValue={query.status ?? ""}>
            <option value="">All statuses</option>
            {CAMPAIGN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </AutoSubmitSelect>
        </div>
      )}
      <div className="sm:w-48">
        <label htmlFor="campaigns-brand" className="sr-only">
          Brand
        </label>
        <AutoSubmitSelect id="campaigns-brand" name="brand" defaultValue={query.brandId ?? ""}>
          <option value="">All brands</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </AutoSubmitSelect>
      </div>
      {owners.length > 0 && (
        <div className="sm:w-48">
          <label htmlFor="campaigns-owner" className="sr-only">
            Owner
          </label>
          <AutoSubmitSelect id="campaigns-owner" name="owner" defaultValue={query.ownerId ?? ""}>
            <option value="">All owners</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </AutoSubmitSelect>
        </div>
      )}
      <button type="submit" className={`${buttonClass.secondary} sr-only focus:not-sr-only`}>
        Apply
      </button>
      {filtered && (
        <Link
          href={campaignListHref(query, {
            search: "",
            status: null,
            brandId: null,
            ownerId: null,
            page: 1,
          })}
          className="col-span-2 py-2 text-sm font-medium text-brand underline-offset-2 hover:underline sm:col-span-1 sm:px-2"
        >
          Clear filters
        </Link>
      )}
    </Form>
  );
}

export function CampaignTable({ rows }: { rows: CampaignListRow[] }) {
  const showBudget = rows.some((r) => r.budget_visible);
  return (
    <>
      {/* Phones */}
      <ul className="divide-y divide-line-soft border-y border-line md:hidden">
        {rows.map((c) => (
          <li key={c.id}>
            <Link
              href={`/campaigns/${c.id}`}
              className="block space-y-0.5 px-1 py-3 no-underline hover:bg-surface/60"
            >
              <p className="truncate font-semibold text-ink">{c.name}</p>
              <p className="flex flex-wrap items-center gap-x-3 text-[13px] text-ink/80">
                <StatusDot tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</StatusDot>
                <SpendTag row={c} />
                {c.start_date && (
                  <span>
                    {formatDate(c.start_date)} – {formatDate(c.end_date)}
                  </span>
                )}
              </p>
            </Link>
          </li>
        ))}
      </ul>

      {/* Tablets and wider */}
      <ListScroll>
        <table className="w-full min-w-[42rem] border-separate lg:min-w-[52rem] border-spacing-0 text-left text-sm">
          <caption className="sr-only">Campaigns</caption>
          <thead className="text-xs text-muted">
            <tr>
              <Th className="w-[34%]">Campaign</Th>
              <Th className="hidden lg:table-cell">Brand</Th>
              <Th>Owner</Th>
              <Th>Dates</Th>
              <Th>Status</Th>
              {showBudget && <Th className="text-right">Budget</Th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="hover:bg-surface/60">
                <Td className="max-w-0">
                  <Link
                    href={`/campaigns/${c.id}`}
                    className="block truncate font-medium text-ink no-underline hover:text-brand hover:underline"
                  >
                    {c.name}
                  </Link>
                  <p className="text-[13px] text-muted">
                    {c.code}
                    {c.type_name && ` · ${c.type_name}`}
                  </p>
                </Td>
                <Td className="hidden lg:table-cell">
                  {c.brand_name ?? <span className="text-muted">—</span>}
                </Td>
                <Td>{c.owner_name ?? <span className="text-muted">—</span>}</Td>
                <Td className="whitespace-nowrap text-ink/80">
                  {c.start_date ? (
                    <>
                      {formatDate(c.start_date)} – {formatDate(c.end_date)}
                    </>
                  ) : (
                    <span className="text-muted">Not set</span>
                  )}
                </Td>
                <Td>
                  <StatusDot tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</StatusDot>
                </Td>
                {showBudget && (
                  <Td className="whitespace-nowrap text-right tabular-nums">
                    {c.budget_visible ? (
                      <>
                        {formatMoney(c.budget_amount, c.currency_code)}
                        <span className="block">
                          <SpendTag row={c} />
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">Hidden</span>
                    )}
                  </Td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ListScroll>
    </>
  );
}

/** "90% of budget used" or "Over budget" while a campaign runs (migration 28). */
function SpendTag({ row }: { row: CampaignListRow }) {
  if (row.status !== "approved" || !row.budget_visible) return null;
  const level = spendLevel(row.budget_amount, row.spend_used);
  if (level !== "near" && level !== "over") return null;
  return (
    <span
      className={`mt-0.5 inline-block whitespace-nowrap rounded-full border px-2 py-px text-xs font-medium text-ink ${
        level === "over"
          ? "border-danger/40 bg-danger-soft"
          : "border-status-warn/50 bg-status-warn/10"
      }`}
    >
      {SPEND_LEVEL_LABEL[level]}
    </span>
  );
}

export function CampaignPagination({ query, total }: { query: CampaignListQuery; total: number }) {
  return (
    <Pager
      label="Campaign pages"
      noun={["campaign", "campaigns"]}
      page={query.page}
      pageSize={query.size}
      total={total}
      hrefFor={(page) => campaignListHref(query, { page })}
      sizeHrefFor={(size) => campaignListHref(query, { size, page: 1 })}
    />
  );
}

function Th({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <th
      scope="col"
      className={`border-b border-line px-3 py-2.5 font-medium ${STICKY_HEAD} ${className}`}
    >
      {children}
    </th>
  );
}

function Td({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <td className={`border-b border-line-soft px-3 py-2.5 text-ink ${className}`}>{children}</td>
  );
}
