"use server";

// Changes on the Campaigns screens (migrations 23, 28, 29 and 34): create, save, submit, approve
// or reject, close and cancel; costs: add, mark as paid, void; channel results; and tracking
// links. Each action checks here that the user holds one of the permissions the
// change can need, and the database function then checks the exact rule for this campaign
// (owner or creator, status, budget access, approval). Every change writes a change-history
// entry in the same transaction, without budget amounts. Logs carry the error code only.
import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";

import { getCurrentUser } from "@/lib/authorization/server";
import type { PermissionKey } from "@/lib/authorization/permission-keys";
import { isId } from "@/lib/settings/format";
import { createClient } from "@/lib/supabase/server";

export interface CampaignActionState {
  /** Shown after the change worked (or when nothing needed changing). */
  done?: string;
  /** The change did not happen. */
  error?: string;
  /** Messages for single fields, by field name. */
  fieldErrors?: Record<string, string>;
  /** The new campaign's id, after createCampaign. */
  campaignId?: string;
}

const NOT_ALLOWED = "Your role is not allowed to make this change to this campaign.";
const GONE = "This campaign no longer exists, or you can no longer see it. Refresh the page.";
const CHANGED =
  "Someone else changed this campaign while you were editing. Nothing was saved: refresh the page to see the latest, then make your change again.";
const TRY_AGAIN =
  "Nothing was changed. Please try again. If it keeps happening, tell the system administrator.";

async function allowed(keys: PermissionKey[]): Promise<CampaignActionState | null> {
  const user = await getCurrentUser(); // redirects a session that has ended
  return keys.some((k) => user.permissions.includes(k)) ? null : { error: NOT_ALLOWED };
}

// The database's wording, put on the field it is about where there is one.
const FIELD_PATTERNS: [RegExp, string][] = [
  [/campaign name/i, "name"],
  [/brand/i, "brand_id"],
  [/campaign.?type/i, "campaign_type_id"],
  [/objective/i, "objective"],
  [/target audience/i, "target_audience"],
  [/end date is before/i, "end_date"],
  [/start date/i, "start_date"],
  [/end date/i, "end_date"],
  [/owner/i, "owner_id"],
  [/budget amount|budget can't change/i, "budget_amount"],
  [/currenc/i, "currency_id"],
  [/target leads/i, "target_leads"],
  [/target mqls/i, "target_mqls"],
  [/target sqls/i, "target_sqls"],
  [/target won deals/i, "target_won_deals"],
  [/target revenue/i, "target_revenue"],
];

function campaignError(fn: string, error: { code: string; message: string }): CampaignActionState {
  switch (error.code) {
    case "22023": {
      // Lists of what is missing, and rules about the whole campaign, go at the top.
      if (/^Complete |not waiting|Only |already closed|Set a budget/i.test(error.message)) {
        return { error: `${error.message}.` };
      }
      const field = FIELD_PATTERNS.find(([re]) => re.test(error.message))?.[1];
      const message = /^Choose an active item/i.test(error.message)
        ? "Choose an item from the list. The one you chose may have just been retired."
        : `${error.message}.`;
      return field ? { fieldErrors: { [field]: message } } : { error: message };
    }
    case "40001":
      return { error: CHANGED };
    case "P0002":
      return { error: GONE };
    case "42501":
      return { error: NOT_ALLOWED };
    default:
      console.error(`${fn} failed:`, error.code);
      return { error: TRY_AGAIN };
  }
}

// ---------------------------------------------------------------------------------------
// Reading the form
// ---------------------------------------------------------------------------------------
type Fields = Record<string, string | number | string[] | null>;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const COUNT = /^\d{1,10}$/;

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "");

function readForm(formData: FormData): { fields: Fields; fieldErrors: Record<string, string> } {
  const fields: Fields = {};
  const fieldErrors: Record<string, string> = {};

  for (const key of ["name", "objective", "target_audience"]) {
    if (formData.has(key)) fields[key] = text(formData, key);
  }
  for (const key of ["brand_id", "campaign_type_id", "owner_id", "currency_id"]) {
    if (!formData.has(key)) continue;
    const value = text(formData, key);
    if (value && !isId(value)) fieldErrors[key] = "Choose an item from the list.";
    else fields[key] = value || null;
  }
  for (const key of ["start_date", "end_date"]) {
    if (!formData.has(key)) continue;
    const value = text(formData, key);
    if (value && !DATE.test(value)) fieldErrors[key] = "Enter a date.";
    else fields[key] = value || null;
  }
  for (const key of ["budget_amount", "target_revenue"]) {
    if (!formData.has(key)) continue;
    const value = text(formData, key).replace(/[,\s]/g, "");
    if (value && !MONEY.test(value)) fieldErrors[key] = "Enter an amount, with up to 2 decimals.";
    else fields[key] = value ? Number(value) : null;
  }
  for (const key of ["target_leads", "target_mqls", "target_sqls", "target_won_deals"]) {
    if (!formData.has(key)) continue;
    const value = text(formData, key).replace(/[,\s]/g, "");
    if (value && (!COUNT.test(value) || Number(value) > 1_000_000_000)) {
      fieldErrors[key] = "Enter a whole number from 0 to 1,000,000,000.";
    } else fields[key] = value ? Number(value) : null;
  }
  // Channels, industries and regions: one hidden field per chosen tag. The marker says
  // the form had them, so choosing none clears the list.
  if (formData.has("lists")) {
    for (const key of ["channel_ids", "industry_ids", "region_ids"]) {
      fields[key] = formData
        .getAll(key)
        .map(String)
        .filter((v) => isId(v));
    }
  }
  return { fields, fieldErrors };
}

// ---------------------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------------------

/** Create a draft from a name (and, for people who may choose one, an owner), blank or from a template. */
export async function createCampaign(
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(["campaigns.create"]);
  if (refused) return refused;

  const name = text(formData, "name");
  if (!name.trim()) return { fieldErrors: { name: "Enter a campaign name." } };
  const fields: Fields = { name };
  const owner = text(formData, "owner_id");
  if (owner) {
    if (!isId(owner)) return { fieldErrors: { owner_id: "Choose an owner from the list." } };
    fields.owner_id = owner;
  }

  const supabase = await createClient();
  // Starting from a template (migration 35): its fields are filled in by the database.
  const template = text(formData, "template_id");
  if (template) {
    if (!isId(template))
      return { fieldErrors: { template_id: "Choose a template from the list." } };
    const { data, error } = await supabase.rpc("create_campaign_from_template", {
      p_template_id: template,
      p_fields: fields,
      p_request_id: randomUUID(),
    });
    if (error) {
      if (error.code === "P0002") {
        return {
          fieldErrors: {
            template_id: "This template was just retired. Choose another, or start blank.",
          },
        };
      }
      return campaignError("create_campaign_from_template", error);
    }
    refresh();
    return { done: "Campaign created.", campaignId: (data as { id: string }).id };
  }

  const { data, error } = await supabase.rpc("create_campaign", {
    p_fields: fields,
    p_request_id: randomUUID(),
  });
  if (error) return campaignError("create_campaign", error);

  refresh();
  return { done: "Campaign created.", campaignId: data as string };
}

/** Save the campaign form. `version` is the campaign as the page read it. */
export async function saveCampaign(
  campaignId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(["campaigns.create", "campaigns.update"]);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const version = text(formData, "version");
  if (!version) return { error: CHANGED };
  const { fields, fieldErrors } = readForm(formData);
  if (Object.keys(fieldErrors).length > 0) {
    return { error: "Check the highlighted fields.", fieldErrors };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_campaign", {
    p_campaign_id: campaignId,
    p_fields: fields,
    p_version: version,
    p_request_id: randomUUID(),
  });
  if (error) {
    const result = campaignError("update_campaign", error);
    return result.fieldErrors && !result.error
      ? { ...result, error: "Check the highlighted fields." }
      : result;
  }

  refresh();
  return { done: data === false ? "No change." : "Saved." };
}

/** Send a draft for approval (or approve it at once where the rules say so). */
export async function submitCampaign(campaignId: string): Promise<CampaignActionState> {
  const refused = await allowed(["campaigns.create", "campaigns.update"]);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_campaign", {
    p_campaign_id: campaignId,
    p_request_id: randomUUID(),
  });
  if (error) return campaignError("submit_campaign", error);

  refresh();
  return {
    done:
      data === "approved"
        ? "Submitted and approved straight away."
        : "Submitted. It is now waiting for approval.",
  };
}

/** Approve, or reject with a reason (back to draft). */
export async function decideCampaign(
  campaignId: string,
  approve: boolean,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(["campaigns.approve"]);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const note = text(formData, "note").trim();
  if (!approve && !note) return { fieldErrors: { note: "Enter a reason for the rejection." } };
  if (note.length > 1000)
    return { fieldErrors: { note: "The note can be up to 1000 characters." } };

  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_campaign", {
    p_campaign_id: campaignId,
    p_approve: approve,
    p_note: note || null,
    p_request_id: randomUUID(),
  });
  if (error) return campaignError("decide_campaign", error);

  refresh();
  return { done: approve ? "Approved." : "Rejected. The campaign is back in draft." };
}

/** Close an approved campaign with its post-campaign review. */
export async function closeCampaign(
  campaignId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(["campaigns.create", "campaigns.close"]);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const review: Fields = {
    results: text(formData, "results"),
    learnings: text(formData, "learnings"),
  };
  const fieldErrors: Record<string, string> = {};
  const leads = text(formData, "actual_leads").replace(/[,\s]/g, "");
  if (!leads) fieldErrors.actual_leads = "Enter the number of leads.";
  else if (!COUNT.test(leads) || Number(leads) > 1_000_000_000) {
    fieldErrors.actual_leads = "Enter a whole number from 0 to 1,000,000,000.";
  } else review.actual_leads = Number(leads);
  // The actual spend is not typed: the database totals the recorded actual costs (migration 28).
  if (!String(review.results).trim()) fieldErrors.results = "Describe the results.";
  if (!String(review.learnings).trim()) fieldErrors.learnings = "Write down what was learned.";
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.rpc("close_campaign", {
    p_campaign_id: campaignId,
    p_review: review,
    p_request_id: randomUUID(),
  });
  if (error) return campaignError("close_campaign", error);

  refresh();
  return { done: "Closed." };
}

/** Cancel a campaign that is not closed, with a reason. */
export async function cancelCampaign(
  campaignId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(["campaigns.create", "campaigns.close"]);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const reason = text(formData, "reason").trim();
  if (!reason) return { fieldErrors: { reason: "Enter a reason for cancelling." } };
  if (reason.length > 1000) {
    return { fieldErrors: { reason: "The reason can be up to 1000 characters." } };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_campaign", {
    p_campaign_id: campaignId,
    p_reason: reason,
    p_request_id: randomUUID(),
  });
  if (error) return campaignError("cancel_campaign", error);

  refresh();
  return { done: "Cancelled." };
}

// ---------------------------------------------------------------------------------------
// Costs (migration 28). The database checks budget access, the campaign's status and the
// fields again; the change history names the category and kind, never the amount.
// ---------------------------------------------------------------------------------------
const SPEND_ROLES: PermissionKey[] = ["campaigns.manage_own_budget", "campaigns.update"];

const EXPENSE_FIELDS: [RegExp, string][] = [
  [/category|Choose an active item/i, "category_id"],
  [/committed or actual/i, "kind"],
  [/amount/i, "amount"],
  [/date/i, "spent_on"],
  [/description/i, "description"],
  [/reason/i, "reason"],
];

function expenseError(fn: string, error: { code: string; message: string }): CampaignActionState {
  if (error.code === "22023") {
    if (/^Complete |only while|already voided|Only a committed/i.test(error.message)) {
      return { error: `${error.message}.` };
    }
    const field = EXPENSE_FIELDS.find(([re]) => re.test(error.message))?.[1];
    const message = /^Choose an active item/i.test(error.message)
      ? "Choose a category from the list. The one you chose may have just been retired."
      : `${error.message}.`;
    return field ? { fieldErrors: { [field]: message } } : { error: message };
  }
  if (error.code === "P0002") {
    return { error: "This cost or campaign no longer exists, or you can no longer see it." };
  }
  return campaignError(fn, error);
}

function readMoney(formData: FormData, key: string, fieldErrors: Record<string, string>) {
  const value = text(formData, key).replace(/[,\s]/g, "");
  if (!value) return null;
  if (!MONEY.test(value) || Number(value) <= 0) {
    fieldErrors[key] = "Enter an amount more than 0, with up to 2 decimals.";
    return null;
  }
  return Number(value);
}

/** Record a cost against an approved campaign's budget. */
export async function addExpense(
  campaignId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(SPEND_ROLES);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const fieldErrors: Record<string, string> = {};
  const category = text(formData, "category_id");
  const kind = text(formData, "kind");
  const date = text(formData, "spent_on");
  const description = text(formData, "description").trim();
  if (!isId(category)) fieldErrors.category_id = "Choose a category.";
  if (kind !== "committed" && kind !== "actual") fieldErrors.kind = "Choose committed or actual.";
  const amount = readMoney(formData, "amount", fieldErrors);
  if (amount === null && !fieldErrors.amount) fieldErrors.amount = "Enter the amount.";
  if (!DATE.test(date)) fieldErrors.spent_on = "Enter the date.";
  if (!description) fieldErrors.description = "Describe the cost.";
  else if (description.length > 200) fieldErrors.description = "Use 200 characters or fewer.";
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.rpc("add_campaign_expense", {
    p_campaign_id: campaignId,
    p_fields: { category_id: category, kind, amount, spent_on: date, description },
    p_request_id: randomUUID(),
  });
  if (error) return expenseError("add_campaign_expense", error);

  refresh();
  return { done: "Cost added." };
}

/** Mark a committed cost as paid: it becomes an actual cost. */
export async function markExpensePaid(
  expenseId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(SPEND_ROLES);
  if (refused) return refused;
  if (!isId(expenseId)) return { error: GONE };

  const fieldErrors: Record<string, string> = {};
  const date = text(formData, "spent_on");
  if (!DATE.test(date)) fieldErrors.spent_on = "Enter the date paid.";
  const amount = readMoney(formData, "amount", fieldErrors);
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_campaign_expense_paid", {
    p_expense_id: expenseId,
    p_fields: { spent_on: date, ...(amount === null ? {} : { amount }) },
    p_request_id: randomUUID(),
  });
  if (error) return expenseError("mark_campaign_expense_paid", error);

  refresh();
  return { done: "Marked as paid." };
}

/** Void a cost with a reason. It stays listed and stops counting. */
export async function voidExpense(
  expenseId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(SPEND_ROLES);
  if (refused) return refused;
  if (!isId(expenseId)) return { error: GONE };

  const reason = text(formData, "reason").trim();
  if (!reason) return { fieldErrors: { reason: "Enter a reason for voiding." } };
  if (reason.length > 1000) {
    return { fieldErrors: { reason: "The reason can be up to 1000 characters." } };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("void_campaign_expense", {
    p_expense_id: expenseId,
    p_reason: reason,
    p_request_id: randomUUID(),
  });
  if (error) return expenseError("void_campaign_expense", error);

  refresh();
  return { done: "Cost voided." };
}

// ---------------------------------------------------------------------------------------
// Channel results (migration 29): one channel's figures for one month. The database checks
// who may enter them (an editor, or the campaign's owner or creator), the status, the
// channel, the month and the figures again.
// ---------------------------------------------------------------------------------------
const RESULTS_ROLES: PermissionKey[] = ["campaigns.create", "campaigns.update"];
const RESULT_FIGURES = ["reach", "impressions", "clicks", "engagements", "registrations"] as const;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function resultsError(fn: string, error: { code: string; message: string }): CampaignActionState {
  if (error.code === "22023") {
    const figure = RESULT_FIGURES.find((f) =>
      new RegExp(`for ${f}$|^${f}`, "i").test(error.message),
    );
    const field = figure
      ? figure
      : /channel/i.test(error.message)
        ? "channel_id"
        : /month/i.test(error.message)
          ? "month"
          : null;
    return field
      ? { fieldErrors: { [field]: `${error.message}.` } }
      : { error: `${error.message}.` };
  }
  if (error.code === "P0002") return { error: GONE };
  return campaignError(fn, error);
}

/** Save (or, with every figure empty, remove) one channel's results for one month. */
export async function saveResults(
  campaignId: string,
  removing: boolean,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(RESULTS_ROLES);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const fieldErrors: Record<string, string> = {};
  const channel = text(formData, "channel_id");
  const month = text(formData, "month");
  if (!isId(channel)) fieldErrors.channel_id = "Choose a channel.";
  if (!MONTH.test(month)) fieldErrors.month = "Choose a month.";
  const figures: Record<string, number | null> = {};
  for (const key of RESULT_FIGURES) {
    const value = text(formData, key).replace(/[,\s]/g, "");
    if (!value) figures[key] = null;
    else if (!COUNT.test(value) || Number(value) > 1_000_000_000) {
      fieldErrors[key] = "Enter a whole number from 0 to 1,000,000,000.";
    } else figures[key] = Number(value);
  }
  const empty = RESULT_FIGURES.every((k) => figures[k] === null && !fieldErrors[k]);
  if (empty && !removing) {
    return { error: "Enter at least one figure. Leave out the ones the platform doesn't give." };
  }
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_campaign_results", {
    p_campaign_id: campaignId,
    p_fields: { channel_id: channel, month, ...figures },
    p_request_id: randomUUID(),
  });
  if (error) return resultsError("save_campaign_results", error);

  refresh();
  return { done: empty ? "Entry removed." : "Results saved." };
}

// ---------------------------------------------------------------------------------------
// Tracking links (migration 34). The database makes the tags and the address, and checks
// who may change links (an editor, or the campaign's owner or creator), the status, the
// channel, the medium and the destination again.
// ---------------------------------------------------------------------------------------
const LINK_FIELDS: [RegExp, string][] = [
  [/label/i, "label"],
  [/channel/i, "channel_id"],
  [/medium/i, "medium_id"],
  [/destination|https:\/\//i, "destination"],
  [/term/i, "term"],
];

function linkError(fn: string, error: { code: string; message: string }): CampaignActionState {
  if (error.code === "22023" || error.code === "23505") {
    if (/closed or cancelled/i.test(error.message)) return { error: `${error.message}.` };
    const field =
      error.code === "23505" ? "label" : LINK_FIELDS.find(([re]) => re.test(error.message))?.[1];
    return field
      ? { fieldErrors: { [field]: `${error.message}.` } }
      : { error: `${error.message}.` };
  }
  if (error.code === "P0002") {
    return { error: "This link or campaign no longer exists, or you can no longer see it." };
  }
  return campaignError(fn, error);
}

/** Create a tracking link on a campaign. */
export async function createLink(
  campaignId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(RESULTS_ROLES);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const fieldErrors: Record<string, string> = {};
  const label = text(formData, "label").trim();
  const channel = text(formData, "channel_id");
  const medium = text(formData, "medium_id");
  const destination = text(formData, "destination").trim();
  const term = text(formData, "term").trim();
  if (!label) fieldErrors.label = "Enter a label.";
  else if (label.length > 100) fieldErrors.label = "Use 100 characters or fewer.";
  if (!isId(channel)) fieldErrors.channel_id = "Choose a channel.";
  if (!isId(medium)) fieldErrors.medium_id = "Choose a medium.";
  if (!destination) fieldErrors.destination = "Enter the destination address.";
  else if (destination.length > 2000) {
    fieldErrors.destination = "The address can be up to 2,000 characters.";
  } else if (!/^https:\/\//i.test(destination)) {
    fieldErrors.destination = "Use an address that starts with https://.";
  }
  if (term.length > 100) fieldErrors.term = "Use 100 characters or fewer.";
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  const supabase = await createClient();
  const { error } = await supabase.rpc("create_campaign_link", {
    p_campaign_id: campaignId,
    p_fields: { label, channel_id: channel, medium_id: medium, destination, term: term || null },
    p_request_id: randomUUID(),
  });
  if (error) return linkError("create_campaign_link", error);

  refresh();
  return { done: "Link created. Copy it from the list." };
}

/** Retire a link (it stays listed, greyed out) or restore it. */
export async function setLinkRetired(
  linkId: string,
  retired: boolean,
): Promise<CampaignActionState> {
  const refused = await allowed(RESULTS_ROLES);
  if (refused) return refused;
  if (!isId(linkId)) return { error: GONE };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_campaign_link_retired", {
    p_link_id: linkId,
    p_retired: retired,
    p_request_id: randomUUID(),
  });
  if (error) return linkError("set_campaign_link_retired", error);

  refresh();
  return { done: retired ? "Link retired." : "Link restored." };
}

// ---------------------------------------------------------------------------------------
// Duplicating and templates (migration 35). campaigns.duplicate is the Director's and the
// Manager's; using a template needs campaigns.create. The database checks again.
// ---------------------------------------------------------------------------------------
const DUPLICATE_ROLES: PermissionKey[] = ["campaigns.duplicate"];

function copyError(fn: string, error: { code: string; message: string }): CampaignActionState {
  if (error.code === "22023" || error.code === "23505") {
    const field = /description/i.test(error.message) ? "description" : "name";
    return { fieldErrors: { [field]: `${error.message}.` } };
  }
  if (error.code === "P0002") {
    return { error: "This campaign or template no longer exists, or you can no longer see it." };
  }
  return campaignError(fn, error);
}

/** "…; left off because retired: Webinar, TikTok." */
function droppedNote(dropped: unknown): string {
  const names = Array.isArray(dropped) ? (dropped as string[]) : [];
  return names.length ? ` Left off because retired: ${names.join(", ")}.` : "";
}

/** Duplicate a campaign into a new draft owned by the caller. */
export async function duplicateCampaign(
  campaignId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(DUPLICATE_ROLES);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const name = text(formData, "name").trim();
  if (!name) return { fieldErrors: { name: "Enter a name for the copy." } };
  if (name.length > 200) return { fieldErrors: { name: "Use 200 characters or fewer." } };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicate_campaign", {
    p_campaign_id: campaignId,
    p_name: name,
    p_request_id: randomUUID(),
  });
  if (error) return copyError("duplicate_campaign", error);

  const result = data as { id: string; code: string; dropped: string[] };
  refresh();
  return {
    done: `Duplicated as ${result.code}. Set its dates, then submit it.${droppedNote(result.dropped)}`,
    campaignId: result.id,
  };
}

/** Save a campaign as a template. */
export async function saveAsTemplate(
  campaignId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(DUPLICATE_ROLES);
  if (refused) return refused;
  if (!isId(campaignId)) return { error: GONE };

  const name = text(formData, "name").trim();
  const description = text(formData, "description").trim();
  const fieldErrors: Record<string, string> = {};
  if (!name) fieldErrors.name = "Enter a template name.";
  else if (name.length > 100) fieldErrors.name = "Use 100 characters or fewer.";
  if (description.length > 500) fieldErrors.description = "Use 500 characters or fewer.";
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_campaign_as_template", {
    p_campaign_id: campaignId,
    p_name: name,
    p_description: description || null,
    p_request_id: randomUUID(),
  });
  if (error) return copyError("save_campaign_as_template", error);

  refresh();
  const dropped = (data as { dropped: string[] }).dropped;
  return { done: `Saved as the template ${name}.${droppedNote(dropped)}` };
}

/** Rename a template and change its description. */
export async function updateTemplate(
  templateId: string,
  _prev: CampaignActionState,
  formData: FormData,
): Promise<CampaignActionState> {
  const refused = await allowed(DUPLICATE_ROLES);
  if (refused) return refused;
  if (!isId(templateId)) return { error: GONE };

  const name = text(formData, "name").trim();
  const description = text(formData, "description").trim();
  const fieldErrors: Record<string, string> = {};
  if (!name) fieldErrors.name = "Enter a template name.";
  else if (name.length > 100) fieldErrors.name = "Use 100 characters or fewer.";
  if (description.length > 500) fieldErrors.description = "Use 500 characters or fewer.";
  if (Object.keys(fieldErrors).length > 0) return { fieldErrors };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_campaign_template", {
    p_template_id: templateId,
    p_name: name,
    p_description: description || null,
    p_request_id: randomUUID(),
  });
  if (error) return copyError("update_campaign_template", error);

  refresh();
  return { done: data ? "Template saved." : "Nothing changed." };
}

/** Retire a template (hidden from New campaign) or restore it. */
export async function setTemplateRetired(
  templateId: string,
  retired: boolean,
): Promise<CampaignActionState> {
  const refused = await allowed(DUPLICATE_ROLES);
  if (refused) return refused;
  if (!isId(templateId)) return { error: GONE };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_campaign_template_retired", {
    p_template_id: templateId,
    p_retired: retired,
    p_request_id: randomUUID(),
  });
  if (error) return copyError("set_campaign_template_retired", error);

  refresh();
  return { done: retired ? "Template retired." : "Template restored." };
}
