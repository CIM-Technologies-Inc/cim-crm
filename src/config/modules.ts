// The module registry (kickoff §8.2; docs/architecture/module-registry.md).
// THE ONLY PLACE modules are listed. Navigation, routes and placeholder pages are generated
// from it: add, rename, regroup, hide (remove) or reorder a module by editing this file only.
import type { PermissionKey } from "@/lib/authorization/permission-keys";

export const MODULE_GROUPS = [
  "Plan & Execute",
  "Manage & Convert",
  "Measure & Control",
  "Administration",
] as const;

export type ModuleGroup = (typeof MODULE_GROUPS)[number];
export type ModuleStatus = "available" | "coming_soon";

export interface ModuleEntry {
  key: string;
  label: string;
  group: ModuleGroup | null;
  path: `/${string}`;
  icon: string;
  status: ModuleStatus;
  /** Needed to see the module: one key, or a list meaning "any of these"; null = everyone. */
  permission: PermissionKey | readonly PermissionKey[] | null;
  description: string;
}

export const MODULES = [
  {
    key: "home",
    label: "Home",
    group: null,
    path: "/home",
    icon: "house",
    status: "available",
    permission: null,
    description: "Your marketing dashboard will appear here.",
  },
  {
    key: "marketing_planning",
    label: "Marketing Planning",
    group: "Plan & Execute",
    path: "/planning",
    icon: "calendar-range",
    status: "coming_soon",
    permission: null,
    description: "Plan marketing activities and set targets for each period.",
  },
  {
    key: "campaigns",
    label: "Campaigns",
    group: "Plan & Execute",
    path: "/campaigns",
    icon: "megaphone",
    status: "available",
    permission: ["campaigns.view", "campaigns.view_own"],
    description: "Plan campaigns, get them approved, and record how they did.",
  },
  {
    key: "channels_tracking",
    label: "Channels & Tracking",
    group: "Plan & Execute",
    path: "/channels",
    icon: "link",
    status: "coming_soon",
    permission: null,
    description: "Track results from each marketing channel and campaign link.",
  },
  {
    key: "online_forms",
    label: "Online Forms (Form Studio)",
    group: "Plan & Execute",
    path: "/forms",
    icon: "clipboard-list",
    status: "coming_soon",
    permission: null,
    description: "Build online forms that collect inquiries.",
  },
  {
    key: "inquiries",
    label: "Inquiries",
    group: "Plan & Execute",
    path: "/inquiries",
    icon: "inbox",
    status: "coming_soon",
    permission: null,
    description: "Receive and respond to customer inquiries.",
  },
  {
    key: "accounts_contacts",
    label: "Accounts & Contacts",
    group: "Plan & Execute",
    path: "/accounts",
    icon: "building-2",
    status: "coming_soon",
    permission: null,
    description: "Keep the companies and people you market to in one place.",
  },
  {
    key: "leads",
    label: "Leads",
    group: "Manage & Convert",
    path: "/leads",
    icon: "target",
    status: "coming_soon",
    permission: null,
    description: "Qualify leads and follow their progress.",
  },
  {
    key: "follow_ups",
    label: "Follow-ups",
    group: "Manage & Convert",
    path: "/follow-ups",
    icon: "list-checks",
    status: "coming_soon",
    permission: null,
    description: "Plan and record follow-up calls, emails and meetings.",
  },
  {
    key: "sales_handoff",
    label: "Sales Handoff (Vtiger)",
    group: "Manage & Convert",
    path: "/handoff",
    icon: "handshake",
    status: "coming_soon",
    permission: null,
    description: "Hand qualified leads to Sales in Vtiger and see the outcome.",
  },
  {
    key: "expenses",
    label: "Expenses",
    group: "Measure & Control",
    path: "/expenses",
    icon: "receipt",
    status: "coming_soon",
    permission: null,
    description: "Record and track marketing expenses.",
  },
  {
    key: "workflows",
    label: "Workflows",
    group: "Measure & Control",
    path: "/workflows",
    icon: "workflow",
    status: "coming_soon",
    permission: null,
    description: "Automate routine steps and reminders.",
  },
  {
    key: "approvals",
    label: "Approvals",
    group: "Measure & Control",
    path: "/approvals",
    icon: "badge-check",
    status: "coming_soon",
    permission: null,
    description: "Request and give approvals.",
  },
  {
    key: "reports_analytics",
    label: "Reports & Analytics",
    group: "Measure & Control",
    path: "/reports",
    icon: "chart-column",
    status: "coming_soon",
    permission: null,
    description: "View dashboards and reports on marketing performance.",
  },
  {
    key: "admin_users",
    label: "Users",
    group: "Administration",
    path: "/admin/users",
    icon: "users",
    status: "available",
    permission: "users.view",
    description: "Create and manage user accounts.",
  },
  {
    key: "admin_roles",
    label: "Roles & Permissions",
    group: "Administration",
    path: "/admin/roles",
    icon: "shield-check",
    status: "available",
    permission: "roles.view",
    description: "Manage roles and what each one is allowed to do.",
  },
  {
    key: "admin_change_history",
    label: "Change History",
    group: "Administration",
    path: "/admin/change-history",
    icon: "history",
    status: "available",
    permission: "audit_logs.view",
    description: "See who changed what, and when.",
  },
  {
    key: "admin_settings",
    label: "Settings & Lists",
    group: "Administration",
    path: "/admin/settings",
    icon: "settings",
    status: "available",
    // OD-41: hidden from users without these since migration 19. lists.update_marketing
    // (migration 32) opens the Lists tab only, for the Marketing Director.
    permission: ["settings.view", "lists.update_marketing"],
    description: "Change system settings and the editable lists.",
  },
] as const satisfies readonly ModuleEntry[];

/** Whether someone with these permissions may see the module. */
export function canSeeModule(entry: ModuleEntry, permissions: readonly string[]): boolean {
  if (entry.permission === null) return true;
  const needed: readonly string[] =
    typeof entry.permission === "string" ? [entry.permission] : entry.permission;
  return needed.some((key) => permissions.includes(key));
}

/** Entries the user may see: no permission needed, or the user holds one of them. */
export function visibleModules(permissions: readonly string[]): readonly ModuleEntry[] {
  return MODULES.filter((m) => canSeeModule(m, permissions));
}

/** The registry entry for a path (exact match, or the entry whose path the URL starts with). */
export function findModuleByPath(pathname: string): ModuleEntry | undefined {
  return (
    MODULES.find((m) => m.path === pathname) ??
    MODULES.find((m) => pathname.startsWith(`${m.path}/`))
  );
}
