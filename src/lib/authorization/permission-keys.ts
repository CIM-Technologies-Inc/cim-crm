// The base-system permission keys (kickoff §6.1), seeded by migration 10.
// Later modules add their keys here and in a migration, together.
export const PERMISSION_KEYS = [
  "users.view",
  "users.create",
  "users.update",
  "users.deactivate",
  "roles.view",
  "roles.assign",
  "audit_logs.view",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];
