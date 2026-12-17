// Settings (Settings & Lists, migration 19): reads for the Settings page. list_settings and
// list_setting_history check settings.view in the database.
import "server-only";

import { createClient } from "@/lib/supabase/server";

export { formatSettingValue, isId } from "./format";

/** How many versions each setting shows; the full record is in Change History. */
export const SETTING_HISTORY_LIMIT = 10;

export interface Setting {
  id: string;
  key: string;
  name: string;
  description: string | null;
  value_type: "integer";
  value: number;
  unit: string | null;
  min_value: number | null;
  max_value: number | null;
  updated_at: string;
  updated_by_name: string | null;
}

export interface SettingVersion {
  id: string;
  value: number;
  previous_value: number | null;
  change_kind: "initial" | "changed" | "restored";
  restored_from: string | null;
  changed_at: string;
  changed_by_name: string | null;
  is_current: boolean;
  total_count: number;
}

export interface SettingWithHistory extends Setting {
  history: SettingVersion[];
  historyTotal: number;
}

/** Every setting with its latest versions, or null if they could not be read. */
export async function fetchSettings(): Promise<SettingWithHistory[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_settings");
  if (error) {
    console.error("list_settings failed:", error.code);
    return null;
  }
  const settings = (data ?? []) as Setting[];

  const histories = await Promise.all(
    settings.map((s) =>
      supabase.rpc("list_setting_history", {
        p_setting_id: s.id,
        p_limit: SETTING_HISTORY_LIMIT,
        p_offset: 0,
      }),
    ),
  );
  const failed = histories.find((h) => h.error);
  if (failed?.error) {
    console.error("list_setting_history failed:", failed.error.code);
    return null;
  }

  return settings.map((s, i) => {
    const history = (histories[i].data ?? []) as SettingVersion[];
    return {
      ...s,
      min_value: s.min_value === null ? null : Number(s.min_value),
      max_value: s.max_value === null ? null : Number(s.max_value),
      history,
      historyTotal: history.length > 0 ? Number(history[0].total_count) : 0,
    };
  });
}
