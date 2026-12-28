// The user detail page: one user (get_user_detail, migration 15) and their change history
// (list_user_history, migrations 16-17). Each function checks its permission in the
// database too; the page checks first (defence in depth).
import "server-only";

import { createClient } from "@/lib/supabase/server";

import type { UserStatus } from "./list";

/** The user page shows only the latest entries; the Change History screen has the rest. */
export const RECENT_ACTIVITY_LIMIT = 10;

export const HISTORY_KINDS = ["all", "changes", "sign_ins"] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];

type SearchParams = Record<string, string | string[] | undefined>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUserId(value: string): boolean {
  return UUID.test(value);
}

/** Reads ?history=changes|sign_ins from the URL. Anything else means all. */
export function parseHistoryKind(params: SearchParams): HistoryKind {
  const value = Array.isArray(params.history) ? params.history[0] : params.history;
  return HISTORY_KINDS.includes(value as HistoryKind) ? (value as HistoryKind) : "all";
}

/** The user page's address showing this kind of activity. */
export function historyHref(userId: string, kind: HistoryKind): string {
  return `/admin/users/${userId}${kind === "all" ? "" : `?history=${kind}`}`;
}

export interface UserDetail {
  id: string;
  email: string;
  display_name: string;
  status: UserStatus;
  must_change_password: boolean;
  temp_password_set_at: string | null;
  password_changed_at: string | null;
  role_id: string | null;
  role_name: string | null;
  /** The typed position, or the role's name while it follows the role (migration 27). */
  position: string | null;
  position_follows_role: boolean;
  last_sign_in_at: string | null;
  created_at: string;
  created_by_name: string | null;
  deactivated_at: string | null;
  deactivated_by_name: string | null;
}

export type UserDetailResult =
  { ok: true; user: UserDetail } | { ok: false; reason: "not_found" | "error" };

export async function fetchUserDetail(id: string): Promise<UserDetailResult> {
  if (!isUserId(id)) return { ok: false, reason: "not_found" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_user_detail", { p_user_id: id }).maybeSingle();
  if (error) {
    console.error("get_user_detail failed:", error.code);
    return { ok: false, reason: "error" };
  }
  if (!data) return { ok: false, reason: "not_found" };
  return { ok: true, user: data as UserDetail };
}

export interface UserHistoryEntry {
  id: string;
  occurred_at: string;
  action: string;
  summary: string;
  detail: string | null;
  actor_type: "user" | "system" | "anonymous";
  actor_name: string | null;
  total_count: number;
}

export type UserHistoryResult =
  { ok: true; entries: UserHistoryEntry[]; total: number } | { ok: false };

export async function fetchUserHistory(id: string, kind: HistoryKind): Promise<UserHistoryResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_user_history", {
    p_user_id: id,
    p_kind: kind,
    p_limit: RECENT_ACTIVITY_LIMIT,
    p_offset: 0,
  });
  if (error) {
    console.error("list_user_history failed:", error.code);
    return { ok: false };
  }
  const entries = (data ?? []) as UserHistoryEntry[];
  return { ok: true, entries, total: entries.length ? Number(entries[0].total_count) : 0 };
}
