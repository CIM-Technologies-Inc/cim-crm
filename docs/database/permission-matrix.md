# M1A Permission Matrix

| | |
|---|---|
| Status | **Approved by the team on 2026-12-14** (kickoff §13 review gate). Only the Administrator's permissions are confirmed; the ❓ cells stay open (OD-5, Proposal DP-15) |
| Sources | Kickoff (2026-12-14) §2.2, §6, §7.4, §9; Proposal §13.1 (background) |
| Rule | Code checks **permission keys only**, never role keys or names. This matrix is data (`role_permissions`) and can change without code changes: since migration 21 an Administrator changes it on **Administration › Roles & Permissions** (OD-2). This document shows the starting defaults; the live matrix is on that screen, and every change is in Change History |
| v2 change | `users.invite` → `users.create`; temporary-password reset added under `users.update` (OD-25) |
| v3 change (2026-12-18) | `settings.view`, `settings.update` and `lists.update` added with Settings & Lists (migration 19, OD-45), Administrator only. **Needs the team's review** |
| v4 change (2026-12-21) | **The Marketing team's roles** (migration 20, OD-5, open-decisions note C): Marketing Director, Marketing Specialist, Marketing Associate and Marketing Intern added; Marketing Staff retired. **Management** gets the four view permissions (product owner's decision 2026-12-21). Every other role still gets none. Permissions become editable on screen later (OD-2) |
| v5 change (2026-12-21) | **`roles.update`** added (migration 21, OD-2), Administrator only: add, rename, retire and restore roles and change their permissions on screen. Nobody can change their own role, and every change keeps someone active who can assign and edit roles (ERD D20) |
| v6 change (2026-12-22) | **The eight `campaigns.*` permissions** (migration 23, M2 Campaigns), with starting grants from the Marketing requirements (open-decisions note C, OD-48, decision C). Sales roles get none. **The Administrator gets none either:** campaigns are Marketing's work, and the Administrator can grant them on Roles & Permissions if needed. **Needs the team's review** |
| v7 change (2026-12-28) | No new permissions. **Channel results** (migration 29) follow existing ones (see §3). **The Administrator still has no campaign permissions: decided by the product owner** (OD-56) |
| v8 change (2026-12-28) | **`lists.review`** added (migration 30, OD-57): Administrator, Marketing Director, Marketing Manager. Campaign creators and editors can add list values from the campaign form (no new permission). **Needs the team's review** |
| v9 change (2026-12-28) | No new permissions. Values typed on a campaign form by people without `lists.review` are **suggestions** until approved (migration 31), in line with Marketing's rule that Specialists, Associates and Interns cannot access settings |
| v10 change (2026-12-28) | **`lists.review` removed; `lists.update_marketing` added** for the Marketing Director (migration 32, OD-57): add, rename, retire and restore values in Brands, Campaign types, Channels, Industries and Regions. Nobody types new values on forms; the Manager has no list access |
| v11 change (2026-12-29) | No new permissions or grants. **Reasons joins the marketing lists** (migration 33, product owner): the Marketing Director keeps Brands, Campaign types, Channels, Industries, Reasons and Regions; Currencies and Expense categories stay with the Administrator (they feed budgets and spend). Both list permissions now say which lists they cover |
| v12 change (2026-12-29) | No new permissions. **Tracking links** (migration 34) follow channel results: anyone who can see a campaign sees its links; `campaigns.update`, or `campaigns.create` on a campaign one owns or created, creates, retires and restores them (draft to approved). **Link mediums** joins the marketing lists (`lists.update_marketing`) |
| v13 change (2026-12-29) | **`campaigns.duplicate`** added (migration 35, OD-59): "Duplicate campaigns and keep templates", Marketing Director and Marketing Manager. Marketing requirements: Specialists, Associates and Interns cannot copy campaigns. Everyone with `campaigns.create` can start a campaign from a template. 21 permissions, 41 grants |

## 1. Permissions and what each one allows

| Key | Allows | Screen |
|---|---|---|
| `users.view` | See the user list and user details (role, status, "Password not yet changed", last sign-in) | Administration › Users |
| `users.create` | Create an account with email, display name, role and a temporary password (shown once) | Users › Create user |
| `users.update` | Edit another user's display name and **position** (job title, migration 27; information only, OD-53); **set a new temporary password** for another user (proposed, OD-25) | User detail |
| `users.deactivate` | Deactivate **and reactivate** a user (proposed pairing, OD-18) | User detail |
| `roles.view` | See roles, which permissions each role grants, and each role's history | Administration › Roles & Permissions (read-only without `roles.update`) |
| `roles.assign` | Change another user's role (choosing the role when creating a user is covered by `users.create`; see OD-19) | User detail |
| `roles.update` | Add, rename, retire and restore roles, and change what each role can do. Not for the editor's own role (ERD D20) | Administration › Roles & Permissions |
| `audit_logs.view` | See the change history for users and access | Administration › Change History; history tab on User detail |
| `settings.view` | See the settings, their history, and the editable lists. Also shows the Settings & Lists menu item (OD-41) | Administration › Settings & Lists |
| `settings.update` | Change a setting within its allowed range, and restore an earlier value | Settings & Lists › Settings |
| `lists.update_marketing` | Add, rename, retire and restore values in Brands, Campaign types, Channels, Industries, Link mediums, Reasons and Regions (Reasons since migration 33, Link mediums since 34). Also shows the Settings & Lists menu item (Lists tab only without `settings.view`) | Administration › Settings & Lists › Lists |
| `lists.update` | Add, rename, retire and restore list items, in every list, including Currencies and Expense categories | Settings & Lists › Lists |
| `campaigns.view` | See every campaign (opens the Campaigns menu) | Campaigns |
| `campaigns.view_own` | See only the campaigns they own or created (also opens the Campaigns menu) | Campaigns |
| `campaigns.create` | Create campaigns, edit their own drafts, submit them, and close or cancel campaigns they created | Campaigns › New campaign; campaign page |
| `campaigns.update` | Edit any campaign that is not closed or cancelled, and choose its owner | Campaign page |
| `campaigns.view_budgets` | See the budget of every campaign they can see | Campaigns list and campaign page |
| `campaigns.manage_own_budget` | See and set the budget of campaigns they own or created | Campaign page |
| `campaigns.approve` | Approve or reject campaigns waiting for approval; their own submissions are approved on submission | Campaigns › Waiting for my approval; campaign page |
| `campaigns.close` | Close or cancel any campaign | Campaign page |
| `campaigns.duplicate` | Duplicate any campaign they can see (budget copied only where they can see it), and save, rename, retire and restore campaign templates | Campaign page (Duplicate, Save as template); Campaigns › Templates |

**Baseline for every active user, with no permission needed:** sign in and out, set own password (forced first change), reset own password by email, read own profile, own role and own permission list.
**While `must_change_password` is true:** only the "Set your password" page, reading their own profile, and sign-out. Everything else is refused by the database (ERD D9).

## 2. Matrix

✅ = seeded · ❌ = not seeded · ❓ = still open (OD-5, OD-45)

Roles in screen order. Marketing Staff was retired by migration 20 (it grants nothing and cannot be assigned; it stays for history).

| Permission | Administrator | Management | Marketing Director | Marketing Manager | Marketing Specialist | Marketing Associate | Marketing Intern | Sales Manager | Sales Representative |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `users.view` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `users.create` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `users.update` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `users.deactivate` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `roles.view` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `roles.assign` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `roles.update` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `audit_logs.view` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `settings.view` | ✅ | ✅ | ❌ ❓ | ❌ ❓ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `settings.update` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `lists.update` | ✅ | ❌ | ❌ ❓ | ❌ ❓ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `lists.update_marketing` | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `campaigns.view` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `campaigns.view_own` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ❌ |
| `campaigns.create` | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `campaigns.update` | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `campaigns.view_budgets` | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `campaigns.manage_own_budget` | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `campaigns.approve` | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `campaigns.close` | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `campaigns.duplicate` | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

- **Administrator: confirmed** by kickoff §2.2 ("Seed full permissions for the Administrator only") and Proposal §13.1.
- **Management: view only** in the admin area (users, roles, change history, settings), by the product owner's decision of 2026-12-21. The Marketing document gives Management "everything"; with today's permissions that would make Management a full Administrator, so each module adds Management's access when it is built.
- **Campaigns (migration 23):** the Director has every campaign permission; the Manager has all but `campaigns.approve` (the Manager can never approve, OD-48); Specialists and Associates see all campaigns, create, and set budgets on their own; Interns see only their own campaigns and create (no budgets); Management sees all campaigns and budgets but does not change or approve them (decision C). Sales roles get none (Sales work in Vtiger, OD-47).
- **Other roles and modules:** the remaining access in note C of [open-decisions.md](../decisions/open-decisions.md) is added with each module (leads, analytics), and everything can be changed on screen (OD-2, migration 21).
- **Settings & Lists:** the Marketing document says Specialists, Associates and Interns cannot access settings. Whether the Director or Manager maintains the lists is still open (OD-45), hence the ❓; until then lists stay Administrator only. Changing system settings (`settings.update`) stays with the Administrator.

### Where the application checks permissions

- **Pages:** each admin page calls `can(<key>)` on the server (`src/lib/authorization/server.ts`). Without the permission it shows "You don't have access to this page" (`NoAccess`), whatever the URL. Users: `users.view`; Roles & Permissions: `roles.view`; Change History: `audit_logs.view`; Settings & Lists: `settings.view`; Campaigns: `campaigns.view` or `campaigns.view_own` (and `campaigns.create` for New campaign).
- **Actions:** Server Functions call `requirePermission(<key>)` before doing anything.
- **Menu:** items without the permission are hidden. This is convenience only, not a control.
- **Database:** RLS and the RPCs check the same keys again (section 3), so a missed check in the app still cannot expose data.

## 3. Protection rules (enforced in database functions, not only in the UI)

| Rule | Source | How it is enforced |
|---|---|---|
| A user cannot change their own role | Kickoff §6.2 | `assign_user_role` rejects `user_id = auth.uid()` |
| A user cannot grant themselves permissions | Kickoff §6.2 | No client write access to `role_permissions`/`user_roles` |
| The last active Administrator cannot be removed or deactivated | Kickoff §6.2 | `assert_admin_remains()`: at least one active user still holds `roles.assign` (ERD D5, **OD-13**) |
| System roles and their permissions are read-only | Kickoff §6.2 | No screen or RPC edits `role_permissions`; migration only (OD-2) |
| Only authorised administrators create users or reset temporary passwords | Kickoff §6.3 | Server `can()` check **and** re-check in the `auth.users` provisioning trigger / `begin_temporary_password_reset` |
| A user cannot clear their own `must_change_password` | Kickoff §6.3 | No client `UPDATE` on `profiles`; only a real password change in Auth clears it (ERD D8) |
| A user with a temporary password cannot use the system | Kickoff §7.1, §9 | `current_user_can_act()` in every policy/RPC + proxy redirect |
| Deactivated users cannot sign in or use anything | Kickoff §9 | Auth ban + `current_user_can_act()` |
| A temporary password left unchanged for 24 hours can no longer be used; Forgot password still works | **Decided** 2026-12-14 (OD-12) | Custom access token hook refuses the session; proxy ends open sessions (ERD D16). The Administrator issues a new temporary password |
| A user cannot deactivate themselves | **Proposed** (OD-16) | `deactivate_user` rejects self |
| An Administrator cannot reset their own temporary password (uses Forgot password instead) | **Proposed** (OD-26) | `begin_temporary_password_reset` rejects self |
| A retired role cannot be newly assigned and grants nothing | **Proposed** | `has_permission` ignores inactive roles; RPCs reject them |
| A setting can only be set within its allowed range | **Proposed ranges** (OD-45) | `update_setting` / `restore_setting_version` check the range; no client write access to `settings` |
| List items are retired, never deleted, and names are unique within a list | **Proposed** (OD-45) | No delete function; unique indexes; no client write access to `list_items` |
| Only the Marketing Director approves campaigns; the Marketing Manager cannot | Marketing requirements; OD-48 | `decide_campaign` requires `campaigns.approve`, which the Manager does not have. A campaign submitted by someone who can approve is approved on submission (decision B) |
| A campaign needs approval when its budget is at or above the approval threshold (default 0: every campaign) | OD-48 | `submit_campaign` reads the Campaign approval threshold setting |
| A campaign's budget cannot change after approval, and budgets are hidden from people who may not see them | Marketing requirements; decision C | `update_campaign` refuses a budget change once approved; the read functions leave the budget out; budget amounts are never written to the change history |
| Closed and cancelled campaigns cannot be changed; campaigns are never deleted | Marketing requirements | The campaign functions refuse changes; there is no delete function and no client access to the tables (ERD D23) |
| Only the creator, or someone with `campaigns.close`, can close or cancel a campaign | Marketing requirements ("only the creator of the campaign, director and manager can close it") | `close_campaign` / `cancel_campaign` |
| Only the Director and Manager copy campaigns and keep templates | Marketing requirements (Specialists, Associates and Interns "cannot … copy files or campaigns"); OD-59 | `duplicate_campaign`, `save_campaign_as_template`, `update_campaign_template`, `set_campaign_template_retired` require `campaigns.duplicate`. Templates hold no budget, because everyone who creates campaigns uses them |
| Spend follows the budget rules: who can see a campaign's budget sees its costs; who can set its budget records, marks paid and voids costs, only while it is approved (no new permissions; Interns have none) | Marketing requirements; product owner 2026-12-28 | `get_campaign`, `list_campaigns`, `add_campaign_expense`, `mark_campaign_expense_paid`, `void_campaign_expense` (migration 28) |
| Channel results: everyone who can see a campaign sees its results; `campaigns.update`, or `campaigns.create` on a campaign one owns or created (Interns included), enters them, only while it is approved. Cost per click and cost per lead only with budget access | Proposal M2; product owner 2026-12-28 (OD-55) | `get_campaign`, `save_campaign_results` (migration 29) |
| The Administrator has no campaign permissions | Product owner 2026-12-28 (OD-56) | No `campaigns.*` grants; nobody can change their own role's permissions, so an Administrator cannot grant them to themselves |
| New list values are not typed on campaign forms: people ask the Marketing Director, who adds them on Settings & Lists (Brands, Campaign types, Channels, Industries, Regions); the Administrator keeps every list. Values and roles are retired, never deleted on screen | Product owner 2026-12-28 (OD-57) | `require_list_editor` in the list functions (migration 32) |
| When delegated, an actor can only assign roles whose permissions they hold themselves | **Not in M1A** (OD-19) | Not needed while only the Administrator holds `users.create` / `roles.assign` |
