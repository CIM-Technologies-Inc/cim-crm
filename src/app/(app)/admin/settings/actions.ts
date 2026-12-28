"use server";

// Changes on the Settings & Lists page (migration 19): change a setting or put an earlier
// value back (settings.update), and add, rename, retire or restore list items (lists.update);
// and review values added from forms: keep, merge, or mark as not the same (lists.review or
// lists.update, migration 30).
// Each action checks the permission here, and the database function checks it again with its
// own rules. Every change writes a change-history entry in the same database transaction.
// Logs carry the error code only.
import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";

import {
  PermissionDeniedError,
  getCurrentUser,
  requirePermission,
} from "@/lib/authorization/server";
import { isId } from "@/lib/settings/format";
import { createClient } from "@/lib/supabase/server";

export interface SettingActionState {
  /** Shown after the change worked (or when nothing needed changing). */
  done?: string;
  /** The change did not happen. */
  error?: string;
  fieldError?: string;
}

const NOT_ALLOWED = "Your role is not allowed to change settings.";
const GONE = "This setting or version no longer exists. Refresh the page.";
const TRY_AGAIN =
  "Nothing was changed. Please try again. If it keeps happening, tell the system administrator.";

async function allowed(): Promise<SettingActionState | null> {
  try {
    await requirePermission("settings.update");
    return null;
  } catch (e) {
    if (e instanceof PermissionDeniedError) return { error: NOT_ALLOWED };
    throw e; // includes the redirect for a session that has ended
  }
}

/** Change a setting to the number in the form's "value" field. */
export async function updateSetting(
  settingId: string,
  _prev: SettingActionState,
  formData: FormData,
): Promise<SettingActionState> {
  const refused = await allowed();
  if (refused) return refused;
  if (!isId(settingId)) return { error: GONE };

  const raw = String(formData.get("value") ?? "").trim();
  if (!/^\d{1,10}$/.test(raw)) return { fieldError: "Enter a whole number." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_setting", {
    p_setting_id: settingId,
    p_value: Number(raw),
    p_request_id: randomUUID(),
  });
  if (error) {
    // The database's own wording for a value outside the allowed range.
    if (error.code === "22023") return { fieldError: `${error.message}.` };
    if (error.code === "P0002") return { error: GONE };
    if (error.code === "42501") return { error: NOT_ALLOWED };
    console.error("update_setting failed:", error.code);
    return { error: TRY_AGAIN };
  }

  refresh();
  return { done: data === false ? "No change: that is already the current value." : "Saved." };
}

/** Put an earlier version's value back. It is saved as a new version. */
export async function restoreSettingVersion(versionId: string): Promise<SettingActionState> {
  const refused = await allowed();
  if (refused) return refused;
  if (!isId(versionId)) return { error: GONE };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("restore_setting_version", {
    p_version_id: versionId,
    p_request_id: randomUUID(),
  });
  if (error) {
    // The old value is outside today's allowed range.
    if (error.code === "22023") return { error: `${error.message}. It can't be restored.` };
    if (error.code === "P0002") return { error: GONE };
    if (error.code === "42501") return { error: NOT_ALLOWED };
    console.error("restore_setting_version failed:", error.code);
    return { error: TRY_AGAIN };
  }

  refresh();
  return { done: data === false ? "No change: that is already the current value." : "Restored." };
}

// ---------------------------------------------------------------------------------------
// Lists: add, rename, retire and restore items. Each action checks lists.update here, and
// the database function checks it again, together with the name and code rules (unique in
// the list ignoring case, retired items included). Items are never deleted.
// ---------------------------------------------------------------------------------------

export interface ListActionState {
  done?: string;
  error?: string;
  nameError?: string;
  codeError?: string;
}

const LISTS_NOT_ALLOWED = "Your role is not allowed to change lists.";
const ITEM_GONE = "This item no longer exists. Refresh the page.";

async function listsAllowed(): Promise<ListActionState | null> {
  try {
    await requirePermission("lists.update");
    return null;
  } catch (e) {
    if (e instanceof PermissionDeniedError) return { error: LISTS_NOT_ALLOWED };
    throw e; // includes the redirect for a session that has ended
  }
}

/** Turns a database error into a message on the right field, or a general one. */
function listError(
  name: string,
  error: { code: string; message: string },
  gone: string,
): ListActionState {
  // The database's own wording: "This list already has an item named …", "Enter a name of
  // 1 to 100 characters", "The code can be up to 20 characters".
  if (error.code === "23505" || error.code === "22023") {
    const message = `${error.message}.`;
    return /\bcode\b/i.test(error.message) ? { codeError: message } : { nameError: message };
  }
  if (error.code === "P0002") return { error: gone };
  if (error.code === "42501") return { error: LISTS_NOT_ALLOWED };
  console.error(`${name} failed:`, error.code);
  return { error: TRY_AGAIN };
}

function itemFields(formData: FormData) {
  return {
    name: String(formData.get("name") ?? ""),
    code: String(formData.get("code") ?? ""),
  };
}

/** Add an item to a list, from the form's "name" and optional "code" fields. */
export async function createListItem(
  listKey: string,
  _prev: ListActionState,
  formData: FormData,
): Promise<ListActionState> {
  const refused = await listsAllowed();
  if (refused) return refused;
  if (!/^[a-z_]{1,40}$/.test(listKey))
    return { error: "This list no longer exists. Refresh the page." };

  const { name, code } = itemFields(formData);
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_list_item", {
    p_list_key: listKey,
    p_name: name,
    p_code: code,
    p_request_id: randomUUID(),
  });
  if (error) {
    return listError("create_list_item", error, "This list no longer exists. Refresh the page.");
  }

  refresh();
  return { done: `Added ${name.trim()}.` };
}

/** Rename an item or change its code. */
export async function updateListItem(
  itemId: string,
  _prev: ListActionState,
  formData: FormData,
): Promise<ListActionState> {
  const refused = await listsAllowed();
  if (refused) return refused;
  if (!isId(itemId)) return { error: ITEM_GONE };

  const { name, code } = itemFields(formData);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("update_list_item", {
    p_item_id: itemId,
    p_name: name,
    p_code: code,
    p_request_id: randomUUID(),
  });
  if (error) return listError("update_list_item", error, ITEM_GONE);

  refresh();
  return { done: data === false ? "No change." : "Saved." };
}

/** Retire an item (retire = true) or restore a retired one. */
export async function setListItemRetired(
  itemId: string,
  retire: boolean,
): Promise<ListActionState> {
  const refused = await listsAllowed();
  if (refused) return refused;
  if (!isId(itemId)) return { error: ITEM_GONE };

  const fn = retire ? "retire_list_item" : "restore_list_item";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, {
    p_item_id: itemId,
    p_request_id: randomUUID(),
  });
  if (error) return listError(fn, error, ITEM_GONE);

  refresh();
  if (data === false) return { done: retire ? "Already retired." : "Already active." };
  return { done: retire ? "Retired." : "Restored." };
}

// ---------------------------------------------------------------------------------------
// Review (migration 30). The database checks lists.review or lists.update again, that both
// values are in the same list, and that the list's values can be merged.
// ---------------------------------------------------------------------------------------
export interface ReviewActionState {
  done?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

const REVIEW_NOT_ALLOWED = "Your role is not allowed to review list values.";

async function reviewAllowed(): Promise<ReviewActionState | null> {
  const user = await getCurrentUser(); // redirects a session that has ended
  return user.permissions.includes("lists.review") || user.permissions.includes("lists.update")
    ? null
    : { error: REVIEW_NOT_ALLOWED };
}

function reviewError(name: string, error: { code: string; message: string }): ReviewActionState {
  if (error.code === "22023") return { error: `${error.message}.` };
  if (error.code === "P0002") return { error: ITEM_GONE };
  if (error.code === "42501") return { error: REVIEW_NOT_ALLOWED };
  console.error(`${name} failed:`, error.code);
  return { error: TRY_AGAIN };
}

/** Keep a value added from a form as it is. */
export async function keepListValue(itemId: string): Promise<ReviewActionState> {
  const refused = await reviewAllowed();
  if (refused) return refused;
  if (!isId(itemId)) return { error: ITEM_GONE };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("keep_list_value", {
    p_item_id: itemId,
    p_request_id: randomUUID(),
  });
  if (error) return reviewError("keep_list_value", error);
  refresh();
  return { done: data === false ? "Already reviewed." : "Kept." };
}

/** Merge one value into another; the form's "into_id" is the value kept. */
export async function mergeListValue(
  itemId: string,
  _prev: ReviewActionState,
  formData: FormData,
): Promise<ReviewActionState> {
  const refused = await reviewAllowed();
  if (refused) return refused;
  const into = String(formData.get("into_id") ?? "");
  const from = String(formData.get("from_id") ?? itemId);
  if (!isId(into)) return { fieldErrors: { into_id: "Choose the value to keep." } };
  if (!isId(from)) return { error: ITEM_GONE };
  if (from === into) return { fieldErrors: { into_id: "Choose a different value." } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("merge_list_value", {
    p_item_id: from,
    p_into_id: into,
    p_request_id: randomUUID(),
  });
  if (error) return reviewError("merge_list_value", error);
  refresh();
  const moved = data as { campaigns: number; results: number };
  const campaigns = `${moved.campaigns} ${moved.campaigns === 1 ? "campaign" : "campaigns"} moved`;
  return {
    done: `Merged. ${campaigns}${moved.results > 0 ? `, ${moved.results} channel results moved` : ""}.`,
  };
}

/** Mark two values flagged as possible duplicates as not the same. */
export async function markListValuesDistinct(
  itemId: string,
  otherId: string,
): Promise<ReviewActionState> {
  const refused = await reviewAllowed();
  if (refused) return refused;
  if (!isId(itemId) || !isId(otherId)) return { error: ITEM_GONE };
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_list_values_distinct", {
    p_item_id: itemId,
    p_other_id: otherId,
    p_request_id: randomUUID(),
  });
  if (error) return reviewError("mark_list_values_distinct", error);
  refresh();
  return { done: "Marked as not the same." };
}
