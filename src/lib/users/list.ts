// The Users list: reads the URL's search options and calls list_users (migration 14).
// list_users checks users.view itself; the page also checks it first (defence in depth).
import "server-only";

import { DEFAULT_PAGE_SIZE, parsePageSize } from "@/lib/paging";
import { createClient } from "@/lib/supabase/server";

export const USER_SORTS = ["name", "email", "last_sign_in", "created"] as const;
export type UserSort = (typeof USER_SORTS)[number];

export const USER_STATUSES = ["active", "deactivated"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface UserListQuery {
  search: string;
  roleId: string | null;
  status: UserStatus | null;
  sort: UserSort;
  desc: boolean;
  page: number;
  /** Rows per page (?size=). */
  size: number;
}

export interface UserListRow {
  id: string;
  email: string;
  display_name: string;
  status: UserStatus;
  must_change_password: boolean;
  role_id: string | null;
  role_name: string | null;
  /** The typed position, or the role's name while it follows the role (migration 27). */
  position: string | null;
  last_sign_in_at: string | null;
  created_at: string;
  total_count: number;
}

export interface RoleOption {
  id: string;
  name: string;
}

type SearchParams = Record<string, string | string[] | undefined>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PAGE = 10_000;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Reads the list options from the URL. Anything unknown falls back to the default. */
export function parseUserListQuery(params: SearchParams): UserListQuery {
  const status = one(params.status);
  const sort = one(params.sort);
  const role = one(params.role);
  const page = Number.parseInt(one(params.page), 10);
  return {
    search: one(params.q).trim().slice(0, 100),
    roleId: UUID.test(role) ? role.toLowerCase() : null,
    status: (USER_STATUSES as readonly string[]).includes(status) ? (status as UserStatus) : null,
    sort: (USER_SORTS as readonly string[]).includes(sort) ? (sort as UserSort) : "name",
    desc: one(params.dir) === "desc",
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1,
    size: parsePageSize(params.size),
  };
}

/** The URL for the list with some options changed. Defaults are left out to keep it short. */
export function userListHref(query: UserListQuery, change: Partial<UserListQuery>): string {
  const next = { ...query, ...change };
  const params = new URLSearchParams();
  if (next.search) params.set("q", next.search);
  if (next.roleId) params.set("role", next.roleId);
  if (next.status) params.set("status", next.status);
  if (next.sort !== "name") params.set("sort", next.sort);
  if (next.desc) params.set("dir", "desc");
  if (next.page > 1) params.set("page", String(next.page));
  if (next.size !== DEFAULT_PAGE_SIZE) params.set("size", String(next.size));
  const qs = params.toString();
  return qs ? `/admin/users?${qs}` : "/admin/users";
}

export type UserListResult = { ok: true; rows: UserListRow[]; total: number } | { ok: false };

export async function fetchUserList(query: UserListQuery): Promise<UserListResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_users", {
    p_search: query.search || null,
    p_role_id: query.roleId,
    p_status: query.status,
    p_sort: query.sort,
    p_desc: query.desc,
    p_limit: query.size,
    p_offset: (query.page - 1) * query.size,
  });
  if (error) {
    console.error("list_users failed:", error.code);
    return { ok: false };
  }
  const rows = (data ?? []) as UserListRow[];
  return { ok: true, rows, total: rows.length ? Number(rows[0].total_count) : 0 };
}

/**
 * Suggestions for the Position field: positions already typed and the active role names
 * (list_position_suggestions, migration 27; needs users.create or users.update).
 */
export async function fetchPositionSuggestions(): Promise<string[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_position_suggestions");
  if (error) {
    console.error("list_position_suggestions failed:", error.code);
    return [];
  }
  return ((data ?? []) as { position: string }[]).map((r) => r.position);
}

/**
 * Roles for the list filter (all) or the Create user form (active only: a retired role cannot
 * be newly assigned). Readable with users.view or roles.view (RLS, migration 7).
 */
export async function fetchRoleOptions({
  activeOnly = false,
}: { activeOnly?: boolean } = {}): Promise<RoleOption[]> {
  const supabase = await createClient();
  let request = supabase.from("roles").select("id, name");
  if (activeOnly) request = request.eq("is_active", true);
  const { data, error } = await request.order("sort_order").order("name");
  if (error) {
    console.error("roles read failed:", error.code);
    return [];
  }
  return (data ?? []) as RoleOption[];
}
