// The change-history events the system records (migrations 5, 8, 9, 12, 19) and how the
// Change History filter names them. Groups match list_audit_logs: 'changes' is every
// user.* event, 'sign_ins' every auth.* event, 'settings' every setting.* event and
// 'lists' every list_item.* event.
export const EVENT_GROUPS = [
  {
    key: "changes",
    label: "All changes",
    groupLabel: "Changes",
    events: [
      { key: "user.created", label: "User created" },
      { key: "user.profile_updated", label: "Display name changed" },
      { key: "user.role_changed", label: "Role changed" },
      { key: "user.temporary_password_reset", label: "Temporary password reset" },
      { key: "user.password_changed", label: "Password changed" },
      { key: "user.email_changed", label: "Sign-in email changed" },
      { key: "user.deactivated", label: "User deactivated" },
      { key: "user.reactivated", label: "User reactivated" },
    ],
  },
  {
    key: "sign_ins",
    label: "All sign-in activity",
    groupLabel: "Sign-in activity",
    events: [
      { key: "auth.signed_in", label: "Signed in" },
      { key: "auth.signed_out", label: "Signed out" },
      { key: "auth.session_expired", label: "Session ended after inactivity" },
      { key: "auth.password_reset_requested", label: "Password reset email sent" },
      { key: "auth.password_reset_completed", label: "Password reset completed" },
    ],
  },
  {
    key: "settings",
    label: "All settings changes",
    groupLabel: "Settings",
    events: [
      { key: "setting.changed", label: "Setting changed" },
      { key: "setting.restored", label: "Setting restored" },
    ],
  },
  {
    key: "lists",
    label: "All list changes",
    groupLabel: "Lists",
    events: [
      { key: "list_item.created", label: "List item added" },
      { key: "list_item.updated", label: "List item changed" },
      { key: "list_item.retired", label: "List item retired" },
      { key: "list_item.restored", label: "List item restored" },
    ],
  },
] as const;

export const EVENT_KEYS: readonly string[] = EVENT_GROUPS.flatMap((g) => [
  g.key,
  ...g.events.map((e) => e.key),
]);
