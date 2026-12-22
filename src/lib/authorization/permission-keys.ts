// The base-system permission keys (kickoff §6.1), seeded by migration 10, the Settings &
// Lists keys from migration 19, and roles.update from migration 21.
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
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
