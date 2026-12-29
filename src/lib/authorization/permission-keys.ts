// The base-system permission keys (kickoff §6.1), seeded by migration 10, the Settings &
// Lists keys from migration 19, roles.update from migration 21, and the campaign keys from
// migration 23, and lists.update_marketing from migration 32.
// Later modules add their keys here and in a migration, together.
export const PERMISSION_KEYS = [
  "users.view",
  "users.create",
  "users.update",
  "users.deactivate",
  "roles.view",
  "roles.assign",
  "roles.update",
  "audit_logs.view",
  "settings.view",
  "settings.update",
  "lists.update",
  "lists.update_marketing",
  "campaigns.view",
  "campaigns.view_own",
  "campaigns.create",
  "campaigns.update",
  "campaigns.view_budgets",
  "campaigns.manage_own_budget",
  "campaigns.approve",
  "campaigns.close",
  "campaigns.duplicate",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
