// Campaign statuses, labels and money formatting, safe in browser and server code.

export const CAMPAIGN_STATUSES = [
  "draft",
  "pending_approval",
  "approved",
  "closed",
  "cancelled",
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: "Draft",
  pending_approval: "Waiting for approval",
  approved: "Approved",
  closed: "Closed",
  cancelled: "Cancelled",
};

/** The dot's colour; the word carries the meaning. */
export const STATUS_TONE: Record<CampaignStatus, "ok" | "warn" | "off"> = {
  draft: "off",
  pending_approval: "warn",
  approved: "ok",
  closed: "off",
  cancelled: "off",
};

export function isCampaignStatus(value: string): value is CampaignStatus {
  return (CAMPAIGN_STATUSES as readonly string[]).includes(value);
}

const MONEY = new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COUNT = new Intl.NumberFormat("en");

/** "PHP 50,000.00"; the bare amount when there is no currency code. */
export function formatMoney(amount: number | string | null, code?: string | null): string {
  if (amount === null || amount === "") return "—";
  const text = MONEY.format(Number(amount));
  return code ? `${code} ${text}` : text;
}

// ---------------------------------------------------------------------------------------
// Spend against budget (migration 28). "Used" is committed + actual: money already agreed
// counts, so the warning comes before the invoices do.
// ---------------------------------------------------------------------------------------

/** The Marketing requirements' alert: spend reaches 90% of the budget. */
export const SPEND_ALERT_AT = 0.9;

export type SpendLevel = "ok" | "near" | "over";

/** How much of the budget is used, or null when there is no budget to compare with. */
export function spendLevel(
  budget: number | string | null,
  used: number | string | null,
): SpendLevel | null {
  if (budget === null || used === null) return null;
  const b = Number(budget);
  const u = Number(used);
  if (b <= 0) return u > 0 ? "over" : null;
  if (u > b) return "over";
  return u >= b * SPEND_ALERT_AT ? "near" : "ok";
}

export const SPEND_LEVEL_LABEL: Record<Exclude<SpendLevel, "ok">, string> = {
  near: "90% of budget used",
  over: "Over budget",
};

/** Today's date in Manila as YYYY-MM-DD (the default date of a new cost). */
export function todayInManila(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
}

/** "12.5%"; a dash when there is nothing to work it out from. */
export function formatRate(value: number | string | null): string {
  if (value === null || value === "") return "—";
  return `${COUNT.format(Number(value))}%`;
}

/** "Oct 2026" from "2026-10". */
export function formatMonth(value: string): string {
  const [y, m] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function formatCount(value: number | null): string {
  return value === null ? "—" : COUNT.format(value);
}

/** "10 Jan 2027" from a "2027-01-10" date, the same in every time zone. */
export function formatDate(value: string | null): string {
  if (!value) return "—";
  const [y, m, d] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

// ---------------------------------------------------------------------------------------
// What a campaign still needs before it can be submitted. The same list as submit_campaign
// (migration 23), which checks again: this only lets the page say so before trying.
// ---------------------------------------------------------------------------------------

/** Field names on the campaign form, and the words used for them in messages. */
export const FIELD_LABEL: Record<string, string> = {
  name: "Campaign name",
  brand_id: "Brand",
  campaign_type_id: "Campaign type",
  owner_id: "Owner",
  start_date: "Start date",
  end_date: "End date",
  objective: "Objective",
  target_audience: "Target audience",
  channel_ids: "Channels",
  industry_ids: "Industries",
  region_ids: "Regions",
  budget_amount: "Budget amount",
  currency_id: "Currency",
  target_leads: "Leads",
  target_mqls: "MQLs",
  target_sqls: "SQLs",
  target_won_deals: "Won deals",
  target_revenue: "Revenue",
};

/** The fields marked "required before you submit" (the budget only for people who set it). */
export function submitRequiredFields(needsBudget: boolean): string[] {
  return [
    "brand_id",
    "start_date",
    "end_date",
    "objective",
    "target_audience",
    "channel_ids",
    ...(needsBudget ? ["budget_amount", "currency_id"] : []),
    "target_leads",
    "target_mqls",
    "target_sqls",
    "target_won_deals",
    "target_revenue",
  ];
}

interface Submittable {
  brand: unknown;
  objective: string | null;
  target_audience: string | null;
  channels: unknown[];
  start_date: string | null;
  end_date: string | null;
  budget_amount: number | null;
  currency: unknown;
  target_leads: number | null;
  target_mqls: number | null;
  target_sqls: number | null;
  target_won_deals: number | null;
  target_revenue: number | null;
}

/** The saved campaign's empty required fields, in form order. */
export function missingForSubmit(c: Submittable, needsBudget: boolean): string[] {
  const empty: Record<string, boolean> = {
    brand_id: !c.brand,
    start_date: !c.start_date,
    end_date: !c.end_date,
    objective: !c.objective,
    target_audience: !c.target_audience,
    channel_ids: c.channels.length === 0,
    budget_amount: c.budget_amount === null,
    currency_id: !c.currency,
    target_leads: c.target_leads === null,
    target_mqls: c.target_mqls === null,
    target_sqls: c.target_sqls === null,
    target_won_deals: c.target_won_deals === null,
    target_revenue: c.target_revenue === null,
  };
  return submitRequiredFields(needsBudget).filter((f) => empty[f]);
}

/** The id of a campaign form field, so messages can link to it. */
export function campaignFieldId(name: string): string {
  return `campaign-field-${name}`;
}

/** Scroll to a campaign form field and put the cursor in it (the first box of a list). */
/** The campaign page's tabs listen for this and switch to Details. */
export const SHOW_DETAILS_EVENT = "campaign:show-details";

/** Switches the campaign page to its Details tab, then runs `then` once it is shown. */
export function showCampaignDetails(then: () => void): void {
  window.dispatchEvent(new Event(SHOW_DETAILS_EVENT));
  requestAnimationFrame(() => requestAnimationFrame(then));
}

export function focusCampaignField(name: string): void {
  showCampaignDetails(() => {
    const el = document.getElementById(campaignFieldId(name));
    if (!el) return;
    const target =
      el.tagName === "FIELDSET"
        ? el.querySelector<HTMLElement>("select, button, input:not([type=hidden])")
        : el;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    target?.focus({ preventScroll: true });
  });
}
