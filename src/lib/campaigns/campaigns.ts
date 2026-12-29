// Campaigns (migrations 23, 24, 28, 29, 34 and 35): reads for the list, the campaign page and the form's
// choices. Every read goes through a database function that checks the caller's campaign
// permissions and leaves out budgets they may not see; the pages check first as well.
import "server-only";

import { DEFAULT_PAGE_SIZE, parsePageSize } from "@/lib/paging";
import { isId } from "@/lib/settings/format";
import { createClient } from "@/lib/supabase/server";

import { isCampaignStatus, type CampaignStatus } from "./format";

// ---------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------
export interface CampaignListQuery {
  search: string;
  status: CampaignStatus | null;
  brandId: string | null;
  ownerId: string | null;
  /** The "Waiting for my approval" tab. */
  waiting: boolean;
  page: number;
  /** Rows per page (?size=). */
  size: number;
}

export interface CampaignListRow {
  id: string;
  code: string;
  name: string;
  status: CampaignStatus;
  brand_name: string | null;
  type_name: string | null;
  owner_id: string;
  owner_name: string | null;
  start_date: string | null;
  end_date: string | null;
  budget_visible: boolean;
  budget_amount: string | number | null;
  currency_code: string | null;
  /** Committed + actual costs, not voided (migration 28); null without budget access. */
  spend_used: string | number | null;
  updated_at: string;
  total_count: number;
}

type SearchParams = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const MAX_PAGE = 10_000;

/** Reads the list options from the URL. Anything unknown falls back to the default. */
export function parseCampaignListQuery(params: SearchParams): CampaignListQuery {
  const status = one(params.status);
  const brand = one(params.brand);
  const owner = one(params.owner);
  const page = Number.parseInt(one(params.page), 10);
  return {
    search: one(params.q).trim().slice(0, 100),
    status: isCampaignStatus(status) ? status : null,
    brandId: isId(brand) ? brand.toLowerCase() : null,
    ownerId: isId(owner) ? owner.toLowerCase() : null,
    waiting: one(params.view) === "waiting",
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1,
    size: parsePageSize(params.size),
  };
}

/** The URL for the list with some options changed. Defaults are left out to keep it short. */
export function campaignListHref(
  query: CampaignListQuery,
  change: Partial<CampaignListQuery>,
): string {
  const next = { ...query, ...change };
  const params = new URLSearchParams();
  if (next.waiting) params.set("view", "waiting");
  if (next.search) params.set("q", next.search);
  if (next.status) params.set("status", next.status);
  if (next.brandId) params.set("brand", next.brandId);
  if (next.ownerId) params.set("owner", next.ownerId);
  if (next.page > 1) params.set("page", String(next.page));
  if (next.size !== DEFAULT_PAGE_SIZE) params.set("size", String(next.size));
  const qs = params.toString();
  return qs ? `/campaigns?${qs}` : "/campaigns";
}

export type CampaignListResult =
  { ok: true; rows: CampaignListRow[]; total: number } | { ok: false };

export async function fetchCampaignList(query: CampaignListQuery): Promise<CampaignListResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_campaigns", {
    p_search: query.search || null,
    p_status: query.status,
    p_brand_id: query.brandId,
    p_owner_id: query.ownerId,
    p_waiting_for_me: query.waiting,
    p_limit: query.size,
    p_offset: (query.page - 1) * query.size,
  });
  if (error) {
    console.error("list_campaigns failed:", error.code);
    return { ok: false };
  }
  const rows = (data ?? []) as CampaignListRow[];
  return { ok: true, rows, total: rows.length ? Number(rows[0].total_count) : 0 };
}

/** How many campaigns are waiting for the caller's approval (0 without campaigns.approve). */
export async function fetchWaitingCount(): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_campaigns", {
    p_waiting_for_me: true,
    p_limit: 1,
    p_offset: 0,
  });
  if (error) {
    console.error("list_campaigns (waiting) failed:", error.code);
    return 0;
  }
  const rows = (data ?? []) as CampaignListRow[];
  return rows.length ? Number(rows[0].total_count) : 0;
}

// ---------------------------------------------------------------------------------------
// One campaign
// ---------------------------------------------------------------------------------------
export interface NamedItem {
  id: string;
  name: string;
}

export interface CampaignDetail {
  id: string;
  code: string;
  name: string;
  status: CampaignStatus;
  brand: NamedItem | null;
  campaign_type: NamedItem | null;
  objective: string | null;
  target_audience: string | null;
  start_date: string | null;
  end_date: string | null;
  owner: NamedItem | null;
  created_by: NamedItem | null;
  created_at: string;
  /** The version a save is based on. */
  updated_at: string;
  budget_visible: boolean;
  budget_amount: number | null;
  currency: (NamedItem & { code: string | null }) | null;
  target_leads: number | null;
  target_mqls: number | null;
  target_sqls: number | null;
  target_won_deals: number | null;
  target_revenue: number | null;
  channels: NamedItem[];
  industries: NamedItem[];
  regions: NamedItem[];
  decision_note: string | null;
  review: {
    actual_spend: number | null;
    actual_leads: number | null;
    results: string | null;
    learnings: string | null;
  } | null;
  cancel_reason: string | null;
  /** Costs recorded against the budget (migration 28); null without budget access. */
  spend: CampaignSpend | null;
  /** Channel results by month, with totals and rates (migration 29); missing before it. */
  results?: CampaignResults;
  /** Tracking links, retired ones included (migration 34); missing before it. */
  links?: CampaignLink[];
  history: {
    from: CampaignStatus | null;
    to: CampaignStatus;
    note: string | null;
    by: string | null;
    at: string;
  }[];
  can: {
    edit: boolean;
    submit: boolean;
    decide: boolean;
    close: boolean;
    cancel: boolean;
    set_budget: boolean;
    change_owner: boolean;
    /** Record, mark paid and void costs: budget access and approved (migration 28). */
    record_spend: boolean;
    /** Enter channel results: approved, and an editor or the owner/creator (migration 29). */
    record_results?: boolean;
    /** Create, retire and restore links: draft to approved, editor or owner/creator (migration 34). */
    manage_links?: boolean;
    /** Duplicate this campaign and save it as a template: campaigns.duplicate (migration 35). */
    duplicate?: boolean;
  };
}

export interface CampaignLink {
  id: string;
  label: string;
  channel: string;
  medium: string;
  destination: string;
  term: string | null;
  /** The finished address with the UTM tags, made by the database. */
  url: string;
  status: "active" | "retired";
  created_by: string | null;
  created_at: string;
  retired_by: string | null;
  retired_at: string | null;
}

export interface CampaignExpense {
  id: string;
  category: string;
  kind: "committed" | "actual";
  amount: number | string;
  spent_on: string;
  description: string;
  recorded_by: string | null;
  recorded_at: string;
  paid_at: string | null;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string | null;
}

export interface CampaignSpend {
  committed: number | string;
  actual: number | string;
  /** Newest first, voided ones included (shown as voided). */
  expenses: CampaignExpense[];
}

export interface ResultFigures {
  reach: number | null;
  impressions: number | null;
  clicks: number | null;
  engagements: number | null;
  registrations: number | null;
  /** Engagements ÷ reach × 100, worked out by the database. */
  engagement_rate: number | string | null;
  /** Clicks ÷ impressions × 100. */
  click_through_rate: number | string | null;
}

export interface CampaignResultRow extends ResultFigures {
  id: string;
  channel_id: string;
  channel: string;
  /** YYYY-MM */
  month: string;
  updated_by: string | null;
  updated_at: string;
}

export interface CampaignResults {
  entries: number;
  months: number;
  totals: ResultFigures & {
    /** Actual spend ÷ clicks; null without budget access. */
    cost_per_click: number | string | null;
    /** Actual spend ÷ actual leads, closed campaigns; null without budget access. */
    cost_per_lead: number | string | null;
    /** Actual leads ÷ registrations × 100, closed campaigns. */
    registration_to_lead_rate: number | string | null;
  };
  by_channel: (ResultFigures & { channel: string })[];
  /** Newest month first. */
  rows: CampaignResultRow[];
}

export type CampaignResult =
  { ok: true; campaign: CampaignDetail } | { ok: false; reason: "not_found" | "error" };

export async function fetchCampaign(id: string): Promise<CampaignResult> {
  if (!isId(id)) return { ok: false, reason: "not_found" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_campaign", { p_campaign_id: id });
  if (error) {
    if (error.code === "P0002") return { ok: false, reason: "not_found" };
    console.error("get_campaign failed:", error.code);
    return { ok: false, reason: "error" };
  }
  return { ok: true, campaign: data as CampaignDetail };
}

// ---------------------------------------------------------------------------------------
// The form's choices
// ---------------------------------------------------------------------------------------
export interface Choice {
  id: string;
  name: string;
  code: string | null;
}

export interface CampaignOptions {
  brands: Choice[];
  campaignTypes: Choice[];
  currencies: Choice[];
  channels: Choice[];
  industries: Choice[];
  regions: Choice[];
  expenseCategories: Choice[];
  linkMediums: Choice[];
}

const LIST_FIELD: Record<string, keyof CampaignOptions> = {
  brands: "brands",
  campaign_types: "campaignTypes",
  currencies: "currencies",
  channels: "channels",
  industries: "industries",
  regions: "regions",
  expense_categories: "expenseCategories",
  link_mediums: "linkMediums",
};

/** Active items of the lists a campaign uses (list_campaign_options, migrations 24, 28, 34). */
export async function fetchCampaignOptions(): Promise<CampaignOptions> {
  const options: CampaignOptions = {
    brands: [],
    campaignTypes: [],
    currencies: [],
    channels: [],
    industries: [],
    regions: [],
    expenseCategories: [],
    linkMediums: [],
  };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_campaign_options");
  if (error) {
    console.error("list_campaign_options failed:", error.code);
    return options;
  }
  for (const row of (data ?? []) as (Choice & { list_key: string })[]) {
    const field = LIST_FIELD[row.list_key];
    if (field) options[field].push({ id: row.id, name: row.name, code: row.code });
  }
  return options;
}

// ---------------------------------------------------------------------------------------
// Templates (migration 35)
// ---------------------------------------------------------------------------------------
export interface CampaignTemplate {
  id: string;
  name: string;
  description: string | null;
  status: "active" | "retired";
  brand_name: string | null;
  type_name: string | null;
  channel_names: string[];
  source_code: string | null;
  updated_at: string;
  updated_by_name: string | null;
  retired_at: string | null;
  retired_by_name: string | null;
}

/**
 * Active templates for everyone who can create campaigns; retired ones too when
 * `includeRetired` and the caller keeps templates. Null when they could not be loaded.
 */
export async function fetchCampaignTemplates(
  includeRetired = false,
): Promise<CampaignTemplate[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_campaign_templates", {
    p_include_retired: includeRetired,
  });
  if (error) {
    console.error("list_campaign_templates failed:", error.code);
    return null;
  }
  return (data ?? []) as CampaignTemplate[];
}

/** People who can own a campaign (needs campaigns.update). */
export async function fetchCampaignOwners(): Promise<NamedItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_campaign_owners");
  if (error) {
    console.error("list_campaign_owners failed:", error.code);
    return [];
  }
  return ((data ?? []) as { id: string; display_name: string }[]).map((o) => ({
    id: o.id,
    name: o.display_name,
  }));
}
