// Roles & Permissions (view only, kickoff §6.2): every role, every permission, which role
// grants which, and how many users hold each role. Plain table reads: Row Level Security
// lets roles.view read roles, permissions, role_permissions and user_roles (migration 7).
// Nothing here changes data: editing what a role can do is an open decision.
import "server-only";

import { createClient } from "@/lib/supabase/server";

export interface RoleSummary {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  userCount: number;
  permissionKeys: Set<string>;
}

export interface PermissionInfo {
  key: string;
  module: string;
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

/** Short names for the known permissions; a new key falls back to its description. */
export const PERMISSION_LABELS: Record<string, string> = {
  "users.view": "View users",
  "users.create": "Create users",
  "users.update": "Edit users and reset temporary passwords",
  "users.deactivate": "Deactivate and reactivate users",
  "roles.view": "View roles and permissions",
  "roles.assign": "Change a user's role",
  "audit_logs.view": "View the change history",
  "settings.view": "View settings and lists",
  "settings.update": "Change and restore settings",
  "lists.update": "Add, rename, retire and restore list items",
};

const rank = (list: string[], value: string) => {
  const i = list.indexOf(value);
  return i === -1 ? list.length : i;
};

export async function fetchRolesOverview(): Promise<RolesOverview> {
  const supabase = await createClient();
  const [roles, permissions, grants, holders] = await Promise.all([
    supabase
      .from("roles")
      .select("id, name, description, is_active")
      .order("sort_order")
      .order("name"),
    supabase.from("permissions").select("id, key, module, action, description"),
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
    groupsByModule
      .get(p.module)!
      .push({ key: p.key, module: p.module, description: p.description });
  }

  return {
    ok: true,
    roles: (
      (roles.data ?? []) as {
        id: string;
        name: string;
        description: string | null;
        is_active: boolean;
      }[]
    ).map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      isActive: r.is_active,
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
