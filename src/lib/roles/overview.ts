// Roles & Permissions: every role, every permission, which role grants which, and how many
// users hold each role. Plain table reads: Row Level Security lets roles.view read roles,
// permissions, role_permissions and user_roles (migration 7). Changes go through the role
// functions of migration 21 (src/app/(app)/admin/roles/actions.ts); nothing here writes.
import "server-only";

import { createClient } from "@/lib/supabase/server";

export interface RoleSummary {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  /** Added on the screen rather than by a migration. */
  isCustom: boolean;
  /** The role's updated_at as the database gave it: sent back with a permission change, so
   *  a save based on an old version is refused. Kept as text to keep its microseconds. */
  version: string;
  userCount: number;
  permissionKeys: Set<string>;
}

export interface PermissionInfo {
  key: string;
  module: string;
  /** Short name; the description when the permission has none. */
  label: string;
  description: string;
}

export interface PermissionGroup {
  module: string;
  label: string;
  permissions: PermissionInfo[];
}

export type RolesOverview =
  { ok: true; roles: RoleSummary[]; groups: PermissionGroup[] } | { ok: false };

const MODULE_LABELS: Record<string, string> = {
  users: "Users",
  roles: "Roles",
  audit_logs: "Change history",
  settings: "Settings",
  lists: "Lists",
};

// Areas in the order the Administration menu shows them; anything new goes last.
const MODULE_ORDER = ["users", "roles", "audit_logs", "settings", "lists"];
// Within an area, the usual order of actions.
const ACTION_ORDER = ["view", "create", "update", "assign", "deactivate"];

const rank = (list: string[], value: string) => {
  const i = list.indexOf(value);
  return i === -1 ? list.length : i;
};

export async function fetchRolesOverview(): Promise<RolesOverview> {
  const supabase = await createClient();
  const [roles, permissions, grants, holders] = await Promise.all([
    supabase
      .from("roles")
      .select("id, name, description, is_active, is_system, updated_at")
      .order("sort_order")
      .order("name"),
    supabase.from("permissions").select("id, key, module, action, label, description"),
    supabase.from("role_permissions").select("role_id, permission_id"),
    supabase.from("user_roles").select("role_id").is("revoked_at", null),
  ]);
  for (const [what, result] of [
    ["roles", roles],
    ["permissions", permissions],
    ["role_permissions", grants],
    ["user_roles", holders],
  ] as const) {
    if (result.error) {
      console.error(`${what} read failed:`, result.error.code);
      return { ok: false };
    }
  }

  const permissionRows = (permissions.data ?? []) as {
    id: string;
    key: string;
    module: string;
    action: string;
    label: string | null;
    description: string;
  }[];
  const keyById = new Map(permissionRows.map((p) => [p.id, p.key]));

  const keysByRole = new Map<string, Set<string>>();
  for (const g of (grants.data ?? []) as { role_id: string; permission_id: string }[]) {
    const key = keyById.get(g.permission_id);
    if (!key) continue;
    if (!keysByRole.has(g.role_id)) keysByRole.set(g.role_id, new Set());
    keysByRole.get(g.role_id)!.add(key);
  }

  const usersByRole = new Map<string, number>();
  for (const h of (holders.data ?? []) as { role_id: string }[]) {
    usersByRole.set(h.role_id, (usersByRole.get(h.role_id) ?? 0) + 1);
  }

  const groupsByModule = new Map<string, PermissionInfo[]>();
  for (const p of [...permissionRows].sort(
    (a, b) =>
      rank(MODULE_ORDER, a.module) - rank(MODULE_ORDER, b.module) ||
      rank(ACTION_ORDER, a.action) - rank(ACTION_ORDER, b.action) ||
      a.key.localeCompare(b.key),
  )) {
    if (!groupsByModule.has(p.module)) groupsByModule.set(p.module, []);
    groupsByModule.get(p.module)!.push({
      key: p.key,
      module: p.module,
      label: p.label ?? p.description,
      description: p.description,
    });
  }

  return {
    ok: true,
    roles: (
      (roles.data ?? []) as {
        id: string;
        name: string;
        description: string | null;
        is_active: boolean;
        is_system: boolean;
        updated_at: string;
      }[]
    ).map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      isActive: r.is_active,
      isCustom: !r.is_system,
      version: r.updated_at,
      userCount: usersByRole.get(r.id) ?? 0,
      permissionKeys: keysByRole.get(r.id) ?? new Set(),
    })),
    groups: [...groupsByModule].map(([module, list]) => ({
      module,
      label:
        MODULE_LABELS[module] ?? module.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()),
      permissions: list,
    })),
  };
}

/** The signed-in user's current role id (Row Level Security lets everyone read their own). */
export async function fetchMyRoleId(userId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("user_roles")
    .select("role_id")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .maybeSingle<{ role_id: string }>();
  if (error) {
    console.error("own role read failed:", error.code);
    return null;
  }
  return data?.role_id ?? null;
}

export interface RoleHistoryEntry {
  id: string;
  occurredAt: string;
  action: string;
  detail: string | null;
  actorName: string | null;
  canRestore: boolean;
}

export const ROLE_HISTORY_LIMIT = 20;

/** One role's latest changes (list_role_history checks roles.view again). */
export async function fetchRoleHistory(
  roleId: string,
): Promise<{ entries: RoleHistoryEntry[]; total: number } | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("list_role_history", {
    p_role_id: roleId,
    p_limit: ROLE_HISTORY_LIMIT,
    p_offset: 0,
  });
  if (error) {
    console.error("list_role_history failed:", error.code);
    return null;
  }
  const rows = (data ?? []) as {
    id: string;
    occurred_at: string;
    action: string;
    detail: string | null;
    actor_name: string | null;
    can_restore: boolean;
    total_count: number;
  }[];
  return {
    total: rows.length > 0 ? Number(rows[0].total_count) : 0,
    entries: rows.map((r) => ({
      id: r.id,
      occurredAt: r.occurred_at,
      action: r.action,
      detail: r.detail,
      actorName: r.actor_name,
      canRestore: r.can_restore,
    })),
  };
}
