"use server";

// Changes on the Settings page (Settings & Lists, migration 19): change a setting, or put an
// earlier value back. Each action checks settings.update here, and the database function
// checks it again, together with the setting's allowed range. Every change keeps a version
// and writes a change-history entry in the same database transaction. Logs carry the error
// code only.
import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";

import { PermissionDeniedError, requirePermission } from "@/lib/authorization/server";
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
  if (!/^\d{1,6}$/.test(raw)) return { fieldError: "Enter a whole number." };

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
