// The change-history events the system records (migrations 5, 8, 9, 12, 19, 21, 23, 27, 28) and how
// the Change History filter names them. Groups match list_audit_logs: 'changes' is every
// user.* event, 'sign_ins' every auth.* event, 'settings' every setting.* event, 'lists'
// every list_item.* event, 'roles' every role.* event and 'campaigns' every campaign.* event.
export const EVENT_GROUPS = [
  {
    key: "changes",
    label: "All changes",
    groupLabel: "Changes",
    events: [
      { key: "user.created", label: "User created" },
      { key: "user.profile_updated", label: "Display name changed" },
      { key: "user.role_changed", label: "Role changed" },
      { key: "user.position_changed", label: "Position changed" },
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
      { key: "list_item.deleted", label: "List item deleted" },
      { key: "list_item.kept", label: "Suggested value approved" },
      { key: "list_item.merged", label: "List items merged" },
      { key: "list_item.marked_distinct", label: "List items marked not the same" },
    ],
  },
  {
    key: "roles",
    label: "All role changes",
    groupLabel: "Roles",
    events: [
      { key: "role.created", label: "Role added" },
      { key: "role.updated", label: "Role renamed or described" },
      { key: "role.permissions_changed", label: "Role permissions changed" },
      { key: "role.permissions_restored", label: "Role permissions restored" },
      { key: "role.retired", label: "Role retired" },
      { key: "role.restored", label: "Role restored" },
      { key: "role.deleted", label: "Role deleted" },
    ],
  },
  {
    key: "campaigns",
    label: "All campaign changes",
    groupLabel: "Campaigns",
    events: [
      { key: "campaign.created", label: "Campaign created" },
      { key: "campaign.updated", label: "Campaign changed" },
      { key: "campaign.submitted", label: "Campaign submitted" },
      { key: "campaign.approved", label: "Campaign approved" },
      { key: "campaign.rejected", label: "Campaign rejected" },
      { key: "campaign.closed", label: "Campaign closed" },
      { key: "campaign.cancelled", label: "Campaign cancelled" },
      { key: "campaign.expense_added", label: "Cost added" },
      { key: "campaign.expense_paid", label: "Cost marked as paid" },
      { key: "campaign.expense_voided", label: "Cost voided" },
      { key: "campaign.results_saved", label: "Results saved" },
      { key: "campaign.results_removed", label: "Results removed" },
      { key: "campaign.link_created", label: "Tracking link created" },
      { key: "campaign.link_retired", label: "Tracking link retired" },
      { key: "campaign.link_restored", label: "Tracking link restored" },
    ],
  },
] as const;

export const EVENT_KEYS: readonly string[] = EVENT_GROUPS.flatMap((g) => [
  g.key,
  ...g.events.map((e) => e.key),
]);
