# M1A Data Dictionary

| | |
|---|---|
| Scope | §1–§9: the base-system tables in the `public` schema (full detail), plus the parts of `auth.users` and `auth.sessions` CIM CRM relies on. §10: **DRAFT** future entities, purpose and key fields only. §11: Settings & Lists (built). §12: Role editing (built). §13: Campaigns (built). §14: Change History speed safeguards (built). §15: User position (built). §16: List values from forms and review (built) |
| Status | **v4 (2026-12-18). Built:** migrations 1–19 are applied to the test database and covered by automated tests (`supabase/tests/`). v4 adds §11 Settings & Lists (migration 19, built ahead of kickoff §4.2 by the product owner's decision, OD-45), the functions from migrations 14–19 (§8), the new change-history events (§7.1) and `auth.sessions` (§1). The v4 additions need the team's review. **v5 (2026-12-23)** adds §13 Campaigns (migrations 23, 24 and 26), the campaign change-history events (§7.1) and §14 the Change History speed safeguards (migration 25); they need the team's review. **v6 (2026-12-28)** adds the user's position (migration 27): the `profiles.position` column (§2), its functions (§8), events (§7.1) and §15; it needs the team's review. **v7 (2026-12-28)** adds spend against budget (migration 28): §13.7 `campaign_expenses`, the Expense categories list, the cost functions and events; it needs the team's review. **v8 (2026-12-28)** adds channel results (migration 29): §13.8 `campaign_channel_results`, `save_campaign_results`, the rates worked out by the database and the results events; it needs the team's review. **v9 (2026-12-28)** adds §16 list values typed in from forms and their review (migration 30), the `lists.review` permission and the new list events; it needs the team's review. **v10 (2026-12-28)**: values from forms become suggestions for everyone but list owners (migration 31, §16). **v11 (2026-12-28)**: values from forms, suggestions and review removed; the Marketing Director keeps the marketing lists; retired values deleted once by a data patch (migration 32, §16). **v12 (2026-12-29)**: Reasons joins the marketing lists (migration 33, §16). **v13 (2026-12-29)** adds tracking links (migration 34): §13.9 `campaign_links`, the Link mediums list, the link functions and events; it needs the team's review. **v14 (2026-12-29)** adds duplicating and templates (migration 35): §13.10, `campaigns.duplicate`, the template tables, functions and events; it needs the team's review |
| Database | Supabase PostgreSQL |
| Conventions | snake_case table and column names (kickoff §5.1); UUID primary keys from `gen_random_uuid()`; all timestamps `timestamptz` in UTC, shown in Asia/Manila (company-standards §4); `created_at` / `updated_at` maintained by a shared `set_updated_at()` trigger |

Legend: **PK** primary key, **FK** foreign key, **UK** unique, **NN** not null. "Proposed" marks a technical default, not an approved business rule.

---

## 1. `auth.users` (owned by Supabase Auth, read-only to CIM CRM)

CIM CRM never writes these columns with SQL. It changes them through the Supabase Auth Admin API on the server only.

| Column | Used for |
|---|---|
| `id` | Identity; equals `profiles.id` |
| `email` | Sign-in email; copied to `profiles.email` by trigger. Created with the email already confirmed |
| `encrypted_password` | **Never read or copied.** The update trigger only checks whether it changed (`IS DISTINCT FROM`), to maintain `must_change_password` |
| `raw_app_meta_data -> 'crm_provisioning'` | `{actor_id, display_name, role_id, position?, request_id}` set by the server's `createUser` call. Read **once**, by the before-update trigger that sets the account up (ERD D6), then removed. Users cannot write `app_metadata` |
| `last_sign_in_at` | Optional "last sign-in" column in User Management, read by a server-side function only |
| `banned_until` | Set through the Admin API on deactivation (cleared on reactivation), so Auth itself refuses sign-in and token refresh |

`auth.sessions` (also Supabase-owned): only `id`, `user_id` and `created_at` are read, by `private.session_state` and the access token hook, to tell whether the caller's session still exists and when it started (ERD D19). Nothing else is read or written.

---

## 2. `profiles`

The application profile, one per Auth user (kickoff §5.1). Kept to the minimum until more fields are approved (OD-4).

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | (none) | **PK**. **FK →** `auth.users.id` `ON DELETE RESTRICT` |
| `email` | text | NN | (none) | **UK**. `CHECK (email = lower(email))`, `CHECK (char_length(email) <= 254)` |
| `display_name` | text | NN | (none) | `CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 100)`. Limit is *proposed* |
| `position` | text | null | (none) | Job title in the office, typed by hand (migration 27, §15). **NULL = follows the current role's name.** `CHECK (position IS NULL OR char_length(btrim(position)) BETWEEN 1 AND 100)`. Limit is *proposed*. Information only: never grants access |
| `status` | text | NN | `'active'` | `CHECK (status IN ('active','deactivated'))` (kickoff §7.5) |
| `must_change_password` | boolean | NN | `true` | True while the user still has a temporary password. Changed **only** by the `auth.users` update trigger (ERD D8). No client can update it |
| `password_changed_at` | timestamptz | null | (none) | Last time the user set their **own** password (forced change or forgot-password flow). Not changed by an Administrator's temporary-password reset |
| `temp_password_set_at` | timestamptz | null | (none) | When the current temporary password was issued (account creation or Administrator reset). Cleared when the user sets their own password. Set **only** by the `auth.users` triggers. The password expires at `temp_password_set_at + temporary_password_lifetime()` (ERD D16) |
| `pending_temp_password_by` | uuid | null | (none) | **FK →** `profiles.id`. Short-lived marker set by `begin_temporary_password_reset()` just before the Admin API changes the password; cleared by the trigger. Technical column, no business meaning |
| `pending_temp_password_at` | timestamptz | null | (none) | When the marker was set. Ignored if older than 5 minutes (*proposed*), so a failed reset cannot misclassify a later password change |
| `deactivated_at` | timestamptz | null | (none) | Set on deactivation, cleared on reactivation |
| `deactivated_by` | uuid | null | (none) | **FK →** `profiles.id` |
| `created_at` | timestamptz | NN | `now()` | |
| `created_by` | uuid | null | (none) | **FK →** `profiles.id`. Null only for the bootstrap Administrator |
| `updated_at` | timestamptz | NN | `now()` | Trigger-maintained |
| `updated_by` | uuid | null | (none) | **FK →** `profiles.id` |

Invariants: `CHECK ((status = 'deactivated') = (deactivated_at IS NOT NULL))`; `CHECK ((pending_temp_password_by IS NULL) = (pending_temp_password_at IS NULL))`; `CHECK (must_change_password = (temp_password_set_at IS NOT NULL))`.
Indexes: unique on `email`; btree on `status`; optional trigram index on `display_name`/`email` for search (plain `ILIKE` is enough at the expected user count).
User Management's **"Password not yet changed"** indicator = `must_change_password` (kickoff §7.4). **"Temporary password expired"** = `must_change_password` and `temp_password_set_at + temporary_password_lifetime() < now()`, calculated when read and never stored.

## 3. `roles`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `key` | text | NN | (none) | **UK**. `CHECK (key ~ '^[a-z][a-z0-9_]{1,49}$')`. Stable, never renamed |
| `name` | text | NN | (none) | Display name, can be renamed. Unique ignoring case and surrounding spaces (`roles_name_lower_key`, migration 21) |
| `description` | text | null | (none) | |
| `is_active` | boolean | NN | `true` | Retire instead of delete. A retired role grants no permissions and cannot be newly assigned |
| `is_system` | boolean | NN | `true` | `true` = created by a migration; `false` = added on the Roles & Permissions screen. Both are editable since migration 21 (OD-2) |
| `sort_order` | smallint | NN | `0` | Display order |
| `created_at` / `updated_at` | timestamptz | NN | `now()` | `updated_at` is also the role's **version**: a permission change sets it, and `set_role_permissions` refuses a save based on an older one (ERD D20) |

Seed rows (migration 10): `administrator` (Administrator), `marketing_manager` (Marketing Manager), `marketing_staff` (Marketing Staff), `sales_manager` (Sales Manager), `sales_representative` (Sales Representative), `management` (Management).

**Migration 20 (2026-12-21, OD-5):** adds `marketing_director` (Marketing Director), `marketing_specialist` (Marketing Specialist), `marketing_associate` (Marketing Associate) and `marketing_intern` (Marketing Intern); gives every role a description and the screen order Administrator, Management, Director, Manager, Specialist, Associate, Intern, Sales Manager, Sales Representative; and **retires `marketing_staff`** (`is_active = false`, kept for history). Grants: [permission-matrix.md](permission-matrix.md).

## 4. `permissions`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `key` | text | NN | (none) | **UK**. `CHECK (key = module \|\| '.' \|\| action)` |
| `module` | text | NN | (none) | `CHECK (module ~ '^[a-z][a-z_]*$')` |
| `action` | text | NN | (none) | `CHECK (action ~ '^[a-z][a-z_]*$')` |
| `label` | text | null | (none) | Short name shown on Roles & Permissions and in change-history details, for example "View users" (migration 21). `CHECK` 1–80 characters when set; readers fall back to `description`. Every permission has one; each new permission should set it |
| `description` | text | NN | (none) | Plain-language meaning shown on Roles & Permissions |
| `created_at` | timestamptz | NN | `now()` | |

Seed rows (kickoff §6.1): `users.view`, `users.create`, `users.update`, `users.deactivate`, `roles.view`, `roles.assign`, `audit_logs.view`. Migration 19 adds `settings.view`, `settings.update` and `lists.update` (§11); migration 21 adds `roles.update` (§12). Each later module adds its own keys (for example `campaigns.view`) as new rows (kickoff §4.3).

## 5. `role_permissions`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `role_id` | uuid | NN | (none) | **PK (part)**. **FK →** `roles.id` `ON DELETE RESTRICT` |
| `permission_id` | uuid | NN | (none) | **PK (part)**. **FK →** `permissions.id` `ON DELETE RESTRICT` |
| `created_at` | timestamptz | NN | `now()` | |
| `created_by` | uuid | null | (none) | **FK →** `profiles.id`. Null for seed rows; the Administrator who granted it on screen otherwise |

Index: btree on `permission_id` (reverse lookup for the last-administrator check).

## 6. `user_roles`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `user_id` | uuid | NN | (none) | **FK →** `profiles.id` `ON DELETE RESTRICT` |
| `role_id` | uuid | NN | (none) | **FK →** `roles.id` `ON DELETE RESTRICT` |
| `assigned_at` | timestamptz | NN | `now()` | |
| `assigned_by` | uuid | null | (none) | **FK →** `profiles.id`. Null only for the bootstrap Administrator |
| `revoked_at` | timestamptz | null | (none) | Null = current assignment |
| `revoked_by` | uuid | null | (none) | **FK →** `profiles.id` |

Constraints: **partial unique index** `ON (user_id) WHERE revoked_at IS NULL` (one current role); `CHECK (revoked_at IS NULL OR revoked_at >= assigned_at)`; `CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))`.
A role change = revoke the current row + insert a new row, in one transaction.

## 7. `audit_logs`

Generic, append-only change history (kickoff §5.1, §7.6).

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `occurred_at` | timestamptz | NN | `now()` | |
| `actor_type` | text | NN | (none) | `CHECK (actor_type IN ('user','system','anonymous'))` |
| `actor_id` | uuid | null | (none) | **FK →** `profiles.id`. `CHECK ((actor_type = 'user') = (actor_id IS NOT NULL))` |
| `action` | text | NN | (none) | `CHECK (action ~ '^[a-z][a-z_]*\.[a-z][a-z_]*$')`, see the catalogue below |
| `resource_type` | text | NN | (none) | `CHECK (resource_type ~ '^[a-z][a-z_]*$')`, e.g. `user`, `role` |
| `resource_id` | uuid | null | (none) | No FK: later modules log their own resources here |
| `summary` | text | NN | (none) | Safe sentence, e.g. "Role changed from Marketing Staff to Marketing Manager" |
| `changes` | jsonb | null | (none) | `{"field": {"from": …, "to": …}}`, allow-listed fields only |
| `metadata` | jsonb | null | (none) | Extra safe context, e.g. `{"was_temporary": true}` |
| `request_id` | text | null | (none) | Correlation ID from the server request |

Indexes: `(occurred_at DESC)`; `(resource_type, resource_id, occurred_at DESC)` for a user's history; `(actor_id, occurred_at DESC)`; `(action)`.
Immutability: ERD D11. **Never stored:** passwords (temporary or own), tokens, reset links, Auth metadata, IP addresses (OD-14).

### 7.1 M1A event catalogue (kickoff §7.6)

| `action` | Actor | Recorded when | Written by | `changes` / `metadata` |
|---|---|---|---|---|
| `user.created` | user | Administrator created the account | `auth.users` provisioning trigger (atomic with creation) | role, display name, position (the typed one or the role's name, migration 27), status. **No password** |
| `user.temporary_password_reset` | user | Administrator set a new temporary password | `auth.users` update trigger | `must_change_password` false → true |
| `user.password_changed` | user | User set their own password: the first change from a temporary password **or** a forgot-password reset | `auth.users` update trigger | `metadata.was_temporary` (true = "first password change completed") |
| `user.profile_updated` | user | Display name changed | RPC | display name from/to |
| `user.position_changed` | user | Position typed, changed or emptied (migration 27) | RPC | position from/to (as shown, so the role's name when it follows the role); `metadata.follows_role` |
| `user.deactivated` / `user.reactivated` | user | Account deactivated / reactivated | RPC | status |
| `user.role_changed` | user | Role changed | RPC | role key from/to; plus position from/to (role names) when the position follows the role (migration 27) |
| `user.email_changed` | system | Auth email changed (OD-15) | `auth.users` update trigger | **no email values**, only the fact |
| `auth.signed_in` / `auth.signed_out` | user | Sign-in / sign-out | server action → `log_audit_event()` | (none) |
| `auth.session_expired` | user | Idle timeout reached and detected by the server, recorded with the user's own session just before it is ended | proxy → `log_audit_event()` | (none) |
| ~~`auth.temporary_password_expired`~~ | (none) | **Not recorded in `audit_logs`** (changed 2026-12-14). The hook refuses the session, but Supabase Auth may roll back the hook's transaction, so a row written there could be lost. Refused sign-ins are kept in Supabase Auth's own logs (OD-14). The sign-in page shows the expired message | (none) | (none) |
| `auth.password_reset_requested` | system | Reset email sent to an **eligible** account (nothing is logged for unknown emails). The server checks the account is active before asking Supabase to send the email | `auth.users` update trigger, when Supabase Auth records that a recovery email was sent (`recovery_sent_at` changes; **verified in Slice B tests**) | (none). No anonymous client access to the change history is needed |
| `auth.password_reset_completed` | user | Reset completed through the "Set new password" page | server action → `log_audit_event()` | (none). Adds context to the `user.password_changed` row the trigger already wrote |
| `setting.changed` / `setting.restored` | user | A setting changed, or an earlier value was restored (migration 19). `resource_type = 'setting'` | `update_setting` / `restore_setting_version` | value from/to |
| `list_item.created` / `list_item.updated` | user | A list item was added, or its name or code changed. `resource_type = 'list_item'` | `create_list_item` / `update_list_item` | name and code from/to (only the fields that changed) |
| `list_item.retired` / `list_item.restored` | user | A list item was retired or brought back | `retire_list_item` / `restore_list_item` | the item's name |
| `list_item.created` (from a form), `list_item.kept`, `list_item.merged`, `list_item.marked_distinct` | user | Migrations 30 and 31 only, removed by migration 32; earlier entries stay readable | (removed) | the name; for a merge, from/to names and how many campaigns and channel results moved |
| `list_item.deleted` | system | A retired list value was deleted by a data patch (2026-12-28; read since migration 32) | data patch | the name it had |
| `role.created` / `role.updated` | user | A role was added, or renamed or described (migration 21). `resource_type = 'role'` | `create_role` / `update_role` | name (and description) from/to; on add, the copied permissions and `copied_from` |
| `role.permissions_changed` / `role.permissions_restored` | user | A role's permissions were set on screen, or put back from its history | `set_role_permissions` / `restore_role_permissions` | the full permission keys from/to; the detail lists what was added and removed |
| `role.retired` / `role.restored` | user | A role was retired or brought back | `retire_role` / `restore_role` | the role's name |
| `role.deleted` | system | A retired role was deleted by a data patch (2026-12-28; read since migration 32) | data patch | the name it had |
| `campaign.created` | user | A campaign was created as a draft (migration 23); since migration 35 also by duplicating (`duplicated_from`: the source code) or from a template (`template`: its name). `resource_type = 'campaign'` | `create_campaign` | code and name |
| `campaign.updated` | user | Campaign fields were changed and saved | `update_campaign` | which fields changed (for example "brand, campaign type"). **Budget amounts are never written to the change history**, only that the budget changed |
| `campaign.submitted` | user | A draft was sent for approval | `submit_campaign` | status from/to |
| `campaign.approved` / `campaign.rejected` | user | The Director approved a waiting campaign, or rejected it back to draft with a reason. Also `campaign.approved` when a campaign is **approved on submission** (decision B, or a budget below the approval threshold), with that reason as the note | `decide_campaign` / `submit_campaign` | status from/to and the note or reason |
| `campaign.closed` | user | An approved campaign was closed with its post-campaign review | `close_campaign` | status from/to. Actual spend is not written |
| `campaign.expense_added` / `campaign.expense_paid` / `campaign.expense_voided` | user | A cost was recorded, a committed cost marked as paid, or a cost voided with a reason (migration 28) | `add_campaign_expense` / `mark_campaign_expense_paid` / `void_campaign_expense` | category name and kind (committed or actual); the reason when voided. **Never the amount or the description** |
| `campaign.results_saved` / `campaign.results_removed` | user | One channel's figures for one month were saved (added or changed), or removed by emptying every figure (migration 29) | `save_campaign_results` | channel name, month (YYYY-MM) and each figure that changed, from/to (counts, not money) |
| `campaign.link_created` / `campaign.link_retired` / `campaign.link_restored` | user | A tracking link was created, retired or restored (migration 34) | `create_campaign_link` / `set_campaign_link_retired` | the label and channel; the medium when created; `metadata.link_id` |
| `campaign.template_created` / `_updated` / `_retired` / `_restored` | user | A campaign template was saved from a campaign, renamed or described, retired or restored (migration 35). `resource_type = 'campaign_template'`; Campaigns filter | `save_campaign_as_template` / `update_campaign_template` / `set_campaign_template_retired` | the name (from/to when renamed), the source campaign code when saved; `description` from/to |
| `campaign.cancelled` | user | A campaign was cancelled with a reason | `cancel_campaign` | status from/to and the reason |

Password events written by the trigger cannot be skipped. A user who changes their password directly through the Auth API, outside our pages, is still recorded and still has the flag cleared. Failed sign-ins are not copied into `audit_logs`; Supabase Auth keeps its own logs (OD-14).

---

## 8. Database functions (M1A)

| Function | Security | Purpose |
|---|---|---|
| `current_user_can_act()` | definer, stable | `auth.uid()` profile is `active` **and** `must_change_password = false` |
| `has_permission(p_key text)` | definer, stable | `current_user_can_act()` + current, active role grants `p_key`. Used by RLS and RPCs |
| `user_has_permission(p_user uuid, p_key text)` | definer, stable, **not granted to clients** | Same check for a given user; used by the provisioning trigger to re-check the creating actor |
| `my_permissions()` | definer, stable | Caller's permission keys, for showing or hiding UI (not a security boundary) |
| `temporary_password_lifetime()` | invoker, stable | **The single source of the temporary-password lifetime** (OD-12). Since migration 19 it reads the **Temporary password expiry** setting (default 24 hours) |
| `temporary_password_expired(p_user uuid)` | definer, stable, **not granted to clients** | True when the user still has a temporary password and it is older than the lifetime. Used by the hook and `my_account_state()` |
| `my_account_state()` | definer, stable | The caller's own `status`, `must_change_password`, temporary-password-expired flag, `session_superseded` and `session_ended` (migrations 15, 18; ERD D19) and `idle_timeout_hours` (the Idle sign-out setting, migration 19). Used by the proxy on every request to route to "Set your password" or end the session. Works without `current_user_can_act()`, like reading one's own profile |
| `custom_access_token_hook(event jsonb)` | definer, **granted to `supabase_auth_admin` only** | Supabase Auth hook (ERD D16). Returns an error, so no session is issued, when: the account has **no profile**; the profile is **deactivated** (in addition to the Auth ban); or the temporary password has **expired** and `authentication_method` is `password` or `token_refresh`. Allows `recovery`. Since migration 15 it also refuses to refresh a session that started before the current temporary password (ERD D19). Writes nothing. Turned on in the dashboard (Authentication › Hooks) for the test and live projects (deployment checklist) |
| `assign_user_role(user_id, role_id, request_id)` | definer | `roles.assign`; no self-change; active target role; last-administrator rule; revoke + insert; audit. Since migration 27: a position that follows the role moves with it (recorded in the same entry); a typed position equal to the new role's name goes back to following the role |
| `deactivate_user(…)` / `reactivate_user(…)` | definer | `users.deactivate`; no self-deactivation (OD-16); last-administrator rule; audit |
| `update_user_profile(user_id, display_name, request_id)` | definer | `users.update`; audit |
| `update_user_position(user_id, position, request_id)` | definer, `authenticated` only (migration 27) | `users.update`. Trims; empty or the current role's name (any capitals) stores NULL (follows the role); max 100 characters (`23514`). No entry when nothing visible changes; otherwise `user.position_changed` |
| `list_position_suggestions()` | definer, stable, `authenticated` only (migration 27) | `users.create` or `users.update`. Typed positions in use plus active role names, once each, A to Z, at most 200. For the Position field's suggestions |
| `begin_temporary_password_reset(user_id, request_id)` / `cancel_temporary_password_reset(user_id)` | definer | `users.update` (OD-25); target active; not self (OD-26); set / clear the pending marker |
| `log_audit_event(p_action, p_request_id)` | definer, **granted to `authenticated` only** | The only client-reachable path into `audit_logs`. A signed-in user records one of four events about **themselves**: `auth.signed_in`, `auth.signed_out`, `auth.session_expired`, `auth.password_reset_completed`. No summary, changes or metadata are accepted from the client |
| `private.write_audit(…)` | invoker, **not granted to clients** | Internal writer for `audit_logs`, used by triggers and admin RPCs |
| `private.require_permission(p_key)` | invoker, not granted to clients | Shared guard for the admin RPCs: returns the caller's id or raises |
| `assert_admin_remains()` | definer | Last-administrator rule (ERD D5), with an advisory lock so two simultaneous changes cannot both pass |
| `private.handle_auth_user_provisioning()` | trigger, `auth.users` **before update**, only when `crm_provisioning` is present | ERD D6/D7 (migration 12): refuse if the account already has a profile; validate the provisioning data (`role_id` or `role_key`; actor holds `users.create`, or bootstrap while `profiles` is empty with a role that grants `roles.assign`; role active); **remove `crm_provisioning` from `app_metadata`** so it never appears in tokens; create the profile (`temp_password_set_at = now()`), the role assignment and the `user.created` audit row |
| `private.require_auth_user_profile()` | **deferred constraint** trigger, `auth.users` after insert, runs at commit | ERD D6/D7: refuse the whole creation if the new account has no profile by commit (public sign-up, invites, social sign-in) |
| `public.password_reset_allowed(p_email text)` | definer, stable, **`service_role` only** (migration 13) | Kickoff §7.3: true only when an **active** account has this email. The Forgot password Server Function asks first and calls Supabase Auth only on true, so unknown and deactivated accounts get no email. Returns yes/no only; not callable from browsers (it would reveal which emails have accounts) |
| `list_users(p_search, p_role_id, p_status, p_sort, p_desc, p_limit, p_offset)` | definer, stable, `authenticated` only (migration 14) | Kickoff §7.4 Users list. Requires `users.view` (checked inside). Search name/email (plain "contains"; `%` and `_` matched literally; max 100 characters), filter by role and status, sort by `name`, `email`, `last_sign_in` or `created`, page size 1-100. Returns the profile fields shown in the list, the current role, `position` (typed, or the role's name; searched too since migration 27), `total_count`, and **only `last_sign_in_at` from `auth.users`**. Writes nothing |
| `get_user_detail(p_user_id)` | definer, stable, `authenticated` only (migration 15) | User page. Requires `users.view`. One user's profile, current role, `position` and `position_follows_role` (migration 27), who created or deactivated them, and **only `last_sign_in_at` from `auth.users`** |
| `list_user_history(p_user_id, p_kind, p_limit, p_offset)` | definer, stable, `authenticated` only (migrations 15–17) | Recent activity on the user page. Requires `audit_logs.view`. `p_kind`: `all`, `changes` (`user.*`) or `sign_ins` (`auth.*`); page size 1–100. Returns the stored summary and a readable detail, never `metadata` or `request_id` |
| `list_audit_logs(p_from, p_to, p_tz, p_event, p_about, p_actor, p_limit, p_offset)` | definer, stable, `authenticated` only (migrations 17, 19, 21, 23, 25) | Change History screen. Requires `audit_logs.view`. Date range as calendar days in the reader's time zone (checked against `pg_timezone_names`); event: a group (`changes`, `sign_ins`, `settings`, `lists`, `roles`, `campaigns`) or one action; "about" matches a user's name or email, a setting's name, a list item's name, a role's name (migration 21) or a campaign's code or name (migration 23); counts and pages through at most 1,000 matches (§14); "done by" matches the actor; plain "contains" search, max 100 characters; page size 1–100. `about_id` is set for users only (the screen links it to the user page) |
| `private.audit_detail(p_action, p_changes)` | invoker, stable, not granted to clients (migrations 17, 19, 21, 23, 27) | The short readable detail shown next to a change, for example "Marketing Staff → Marketing Manager", "8 → 10", "Acme → Acme Corp" or "Added: View users; Removed: View the change history" |
| `private.session_predates_temp_password(p_user, p_session)` | invoker, stable, not granted to clients (migration 15) | Used by the access token hook: true when the session started before the user's current temporary password (ERD D19) |
| `private.session_state(p_user, p_session, p_issued_at)` | invoker, stable, not granted to clients (migration 18) | `ok`, `superseded` (the session, or the token if Supabase already deleted the session, is older than the current temporary password) or `ended` (the session no longer exists). Used by `my_account_state()` |
| `private.handle_auth_user_updated()` | trigger, `auth.users` update | ERD D8: email sync. Own password change → clear the flag and `temp_password_set_at`, set `password_changed_at`, audit. Administrator reset → set the flag and a new `temp_password_set_at`, audit. Recovery email sent → `auth.password_reset_requested` |

All functions set `search_path = ''` and use schema-qualified names. `EXECUTE` is revoked from `public`/`anon` and granted only where needed.

**Schemas.** Functions that clients never call directly live in the **`private`** schema, which the Supabase Data API does not expose and client roles cannot use: `set_updated_at`, `prevent_audit_log_change`, `write_audit`, `user_has_permission`, `assert_admin_remains`, `temporary_password_lifetime`, `temporary_password_expired`, `audit_detail`, `session_predates_temp_password`, `session_state`, the Settings & Lists helpers (§11) and the `auth.users` trigger functions. Functions that clients or RLS policies call stay in `public`. Supabase grants `EXECUTE` on new `public` functions and `ALL` on new `public` tables to client roles by default, so every migration revokes them explicitly.

## 9. Row Level Security summary

RLS is enabled on every table. There is no `anon` access. Policies require `current_user_can_act()`, **except** reading one's own profile, which the "Set your password" page needs.

| Table | SELECT | INSERT / UPDATE / DELETE (clients) |
|---|---|---|
| `profiles` | own row (always); all rows with `users.view` | none (RPC / trigger only) |
| `roles` | `roles.view` or `users.view` (the user list shows role names); the caller's own current role | none (migrations only, M1A) |
| `permissions`, `role_permissions` | `roles.view`; own permission keys via `my_permissions()` | none (migrations only, M1A) |
| `user_roles` | own rows; all with `users.view` or `roles.view` | none (RPC / trigger only) |
| `audit_logs` | `audit_logs.view` | none; immutability trigger |
| `settings`, `setting_versions`, `lists`, `list_items` | `settings.view` (migration 19) | none (RPC only, §11) |

Service-role (server-only) access is used **only** for Auth Admin API calls: `createUser`, `updateUserById` (temporary password, ban/unban) and reading `last_sign_in_at`. It is never used for ordinary table reads or writes. **Migrations 7 and 19 revoke all table privileges from `service_role`**, so the database enforces this in every environment, whatever the project's default grants (the test project grants none by default; older projects grant all).

The last-administrator rule (`assert_admin_remains`) counts every **active** user whose current, active role grants `roles.assign`, including one who has not yet changed a temporary password, so a newly created Administrator can take over.

---

## 10. DRAFT: future entities (subject to change)

> **DRAFT: subject to change.** This section gives each entity's purpose and key fields only. Types, nullability and constraints are deliberately not set (kickoff §5.2). **No tables are created for any of these now.** The relationships are in [erd-draft-full-system.md](erd-draft-full-system.md). The Q numbers refer to its section 4.

Conventions every entity would follow: a UUID `id`, `created_at`/`updated_at`, and actor columns (`created_by` and similar) that reference `profiles.id`. These are not repeated below. "Typed" means a `*_typed` value next to a list value (S8). *Candidate* means the entity is not in the kickoff's list (Q10).

### 10.1 Settings and lists

**Built** (migration 19): settings with versions, and the editable lists, are no longer draft. See §11. Brands, channels, industries, reasons, campaign types and currencies are **items of one shared list table**, not separate tables (ERD D18).

Still draft, added when their module needs them:

| Entity | Purpose | Key fields |
|---|---|---|
| brand groups | Brands grouped under a parent brand | a parent link on brand items, or a link table |
| `lead_sources` *(candidate)* | Sources within a channel | channel, name, active |
| `lead_stages` *(candidate)* | Configurable lead statuses | code, name, marketing or sales side, order, closed |
| `products` *(candidate)* | Products per brand | brand, name, active |
| `currency_rates` *(candidate)* | Monthly rate to PHP | currency, month, rate |
| reason categories | Which reasons apply to disqualification, rejection, loss or overrides | category per reason item |

### 10.2 Planning

| Entity | Purpose | Key fields |
|---|---|---|
| `marketing_plans` | A plan for a period | period type, period start, status, owner |
| `plan_objectives` | What the plan aims to achieve (Q5) | plan, objective, typed objective |
| `plan_targets` | Numeric targets per period, person, brand or segment (Q2) | plan, objective, metric, target value, person, brand, segment |

### 10.3 Campaigns

**Built in part (migrations 23, 24 and 26): see §13.** What was built differs from this draft: one owner per campaign (no `campaign_owners`); the budget is one amount and currency on the campaign (no `campaign_budgets`, OD-33 interim); the expected results are five fixed columns on the campaign (no `campaign_targets`, OD-34 interim); channels are one of the campaign's chosen list items (no `campaign_channels`); no plan link (Planning is not built, OD-35 interim); no typed values. Expenses, expense categories, channel results and tracking links are not built yet; the rows below stay as the draft for them.

| Entity | Purpose | Key fields |
|---|---|---|
| `campaigns` | A marketing campaign | campaign code, name, plan, type (+ typed), objective (+ typed), brand (+ typed), status, start and end dates |
| `campaign_owners` | People responsible for a campaign | campaign, owner (or typed name for a person without an account), primary |
| `campaign_budgets` | Budget for a campaign (Q3) | campaign, amount, currency |
| `campaign_expenses` | Committed and actual spend | campaign, expense category, committed or actual, amount, currency, date, recorded by |
| `expense_categories` | Expense category list | name, active |
| `campaign_targets` | Expected results for a campaign (Q4) | campaign, metric, target value |
| `campaign_channels` | Channels a campaign runs on | campaign, channel (+ typed) |
| `channel_results` | Reach and engagement per channel and period. **Built** as `campaign_channel_results` (migration 29, §13.8) | campaign channel, period, reach, impressions, clicks, engagements |
| `tracking_links` | Tagged links that attribute visits and forms to a campaign. **Built** as `campaign_links` (migration 34, §13.9) | campaign, channel, UTM values, destination URL |

### 10.4 Online forms

| Entity | Purpose | Key fields |
|---|---|---|
| `forms` | A form built in Form Studio | name, brand, campaign, status, public address |
| `form_versions` | Each published version of a form | form, version number, definition, privacy notice version, published at, published by |
| `form_submissions` | One submitted form | form version, answers, tracking link, UTM values, spam status, submitted at |
| `consents` | Consent given (or withdrawn) by a contact | contact, form submission, purpose, wording shown, privacy notice version, given at, withdrawn at |
| `privacy_notice_versions` | Versions of the privacy notice that forms link to | version, address, effective from |
| `form_events` *(candidate)* | Form analytics | form, event (view, start, step, complete), step, occurred at |

### 10.5 Customers

| Entity | Purpose | Key fields |
|---|---|---|
| `accounts` | A company | name, industry, customer classification |
| `contacts` | A person, usually at an account. Holds most personal data (S10) | account, name, email, phone, job title, do not contact, anonymized at |

### 10.6 Inquiries and leads

| Entity | Purpose | Key fields |
|---|---|---|
| `inquiries` | One request from a contact (form, email, call, event) | inquiry code, contact, lead, form submission, source, campaign, received at, response due, owner, status |
| `leads` | A sales opportunity being qualified by Marketing (Q6, Q7) | lead code, contact, account, brand, original source, original campaign, status, marketing owner, sales rep, next follow-up |
| `lead_status_history` | Every status change, with its reason | lead, from status, to status, reason, changed by, changed at |
| `lead_collaborators` | Other people who work on a lead (Q6) | lead, person, brand, access |
| `lead_scores` | A lead's score at a point in time | lead, total, band, current, override, override reason, scored by |
| `lead_score_details` | How each factor contributed to a score | score, factor, points, explanation |
| `score_factors` | Configurable scoring factors | name, maximum points, rule, active |

### 10.7 Follow-up

| Entity | Purpose | Key fields |
|---|---|---|
| `activities` | A call, email or meeting that happened | lead, contact, type, occurred at, outcome, summary, logged by |
| `tasks` | A follow-up to do | lead, inquiry or campaign, title, assigned to, due at, status |
| `lead_alerts` *(candidate)* | Untouched and cold lead alerts | lead, alert type, side, raised, escalated, resolved |

### 10.8 Sales handoff

| Entity | Purpose | Key fields |
|---|---|---|
| `handoffs` | A qualified lead sent to Sales | lead, submitted by, submitted at, status, rejection reason |
| `opportunity_outcomes` | Outcome fields read back from the Vtiger opportunity (S6, Q1). The opportunity stays in Vtiger | handoff, status, amount, currency, close date, loss reason, last read at |
| `external_record_links` | References to Vtiger records (S5) | system, CIM CRM record type and ID, external module, external ID |
| `sync_log` | Every sync attempt with Vtiger (Q8) | direction, record type and ID, idempotency key, result, error code, correlation ID, at |
| `sync_retry_queue` | Failed syncs waiting to be retried (Q8) | sync log entry, attempts, next retry at, status |

### 10.9 Attribution

| Entity | Purpose | Key fields |
|---|---|---|
| `campaign_touches` | An interaction credited to a campaign | contact, lead, campaign, tracking link, source, type, occurred at, first touch, last touch |

### 10.10 Workflows and approvals

| Entity | Purpose | Key fields |
|---|---|---|
| `workflows` | An automation rule | name, record type, trigger, conditions, actions, enabled |
| `workflow_runs` | Each time a workflow ran | workflow, record type and ID, started at, result, details |
| `approval_rules` | Which items need approval, and by whom | item type, conditions, levels, mode, enabled |
| `approval_rule_approvers` | Approvers per level | rule, level, approver person or approver role |
| `approval_requests` | One item waiting for approval | rule, item type and ID, status, current level, requested by |
| `approval_decisions` | Each approver's decision | request, level, approver, decision, comment |
| `notifications` | Messages to users | recipient, channel, title, record type and ID, read at |

### 10.11 Reporting

| Entity | Purpose | Key fields |
|---|---|---|
| `saved_filters` | A user's saved dashboard filters | user, dashboard, name, filters |
| `saved_reports` | A saved report definition | name, standard or custom, fields, filters, grouping, owner |
| `report_schedules` | When a report is sent, and to whom | report, frequency, recipients, format, next run |
| `report_runs` *(candidate)* | Each generated report | schedule, generated at, status, file |

### 10.12 Privacy

| Entity | Purpose | Key fields |
|---|---|---|
| `privacy_requests` | A data subject's request (find, export, correct, anonymize) | contact, request type, status, handled by, completed at |
| `retention_reviews` | A record that data was reviewed against retention rules (Q9, OD-8) | scope, reviewed by, reviewed at, decision |

### 10.13 Cross-module candidates

| Entity | Purpose | Key fields |
|---|---|---|
| `document_sequences` *(candidate)* | Running business numbers issued by the database | document type, year, last number |
| `attachments` *(candidate)* | Files attached to any record | record type and ID, file name, storage path, uploaded by |
| `import_jobs`, `import_job_errors` *(candidate)* | Bulk imports and their row errors | record type, column mapping, status, rows total and failed, started by; row, error |

---

## 11. Settings and lists (built, migration 19)

Built ahead of kickoff §4.2 by the product owner's decision on 2026-12-17 (OD-45; ERD D17, D18). RLS: read with `settings.view`; no client writes (§9). Every change writes a change-history row (§7.1).

### 11.1 `settings`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `key` | text | NN | (none) | **UK**. `CHECK (key ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$')`, e.g. `session.idle_timeout_hours`. Stable; code refers to settings by key |
| `name` | text | NN | (none) | Shown on the Settings page. `CHECK (char_length(btrim(name)) BETWEEN 1 AND 100)` |
| `description` | text | null | (none) | What the setting does |
| `value_type` | text | NN | (none) | `CHECK (value_type IN ('integer'))`. More types are added with the first setting that needs one |
| `value` | jsonb | NN | (none) | The current value, checked against `value_type` and the range |
| `unit` | text | null | (none) | e.g. `hours` |
| `min_value` / `max_value` | numeric | null | (none) | Allowed range. `CHECK (min_value <= max_value)` when both are set |
| `sort_order` | smallint | NN | `0` | Display order |
| `created_at` / `updated_at` | timestamptz | NN | `now()` | `updated_at` trigger-maintained |
| `updated_by` | uuid | null | (none) | **FK →** `profiles.id`. Null until first changed |

Seed rows:

| `key` | Name | Default | Allowed | Read by |
|---|---|---|---|---|
| `session.idle_timeout_hours` | Idle sign-out | 8 hours | 1–24 (*proposed*) | `my_account_state()` → proxy (OD-6) |
| `auth.temporary_password_lifetime_hours` | Temporary password expiry | 24 hours | 1–72 (*proposed*) | `temporary_password_lifetime()` (OD-12). A change also applies to temporary passwords already given out |

### 11.2 `setting_versions`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `setting_id` | uuid | NN | (none) | **FK →** `settings.id` `ON DELETE RESTRICT` |
| `value` | jsonb | NN | (none) | The value from this version on |
| `previous_value` | jsonb | null | (none) | Null for the starting value |
| `change_kind` | text | NN | (none) | `CHECK (change_kind IN ('initial','changed','restored'))` |
| `restored_from` | uuid | null | (none) | **FK →** `setting_versions.id`. `CHECK ((change_kind = 'restored') = (restored_from IS NOT NULL))` |
| `changed_at` | timestamptz | NN | `clock_timestamp()` | |
| `changed_by` | uuid | null | (none) | **FK →** `profiles.id`. Null for the starting value |

Index: `(setting_id, changed_at DESC)`. The newest row is the current value.

### 11.3 `lists`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `key` | text | NN | (none) | **PK**. `CHECK (key ~ '^[a-z][a-z_]{1,49}$')` |
| `name` | text | NN | (none) | `CHECK (char_length(btrim(name)) BETWEEN 1 AND 100)` |
| `description` | text | null | (none) | |
| `sort_order` | smallint | NN | `0` | |
| `created_at` | timestamptz | NN | `now()` | |

Rows: Brands, Channels, Industries, Reasons, Campaign types, Currencies (migration 19) and **Regions** (migration 22). **Starting values (migration 22)**, from the Marketing requirements of 2026-12-21: 19 Brands (the document's products and services), 20 Channels (its lead sources; one list serves campaigns and leads), 5 Industries (AEC, Manufacturing, Education, IT, Government) and 6 Regions (NCR, North Luzon, South Luzon, Visayas, Mindanao, International). Obvious spelling slips corrected; no codes. **Campaign types (migration 26)**, from the product owner on 2026-12-23: Webinar, Seminar, Workshop, Forum, Paid Ads, Email Marketing, Product Launch, Promotion, Trade Show, Telemarketing, SEO, Other; added the same way, no codes. Reasons and Currencies start empty until the team supplies them (migration 23 adds the currencies).

Seed rows: `brands`, `channels`, `industries`, `reasons`, `campaign_types`, `currencies`. A new list is a row added by migration.

### 11.4 `list_items`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `list_key` | text | NN | (none) | **FK →** `lists.key` `ON DELETE RESTRICT` |
| `name` | text | NN | (none) | Trimmed, 1–100 characters. **Unique in its list ignoring case, retired items included** (index on `(list_key, lower(name))`) |
| `code` | text | null | (none) | Optional short code (e.g. a currency code). Trimmed, 1–20 characters; unique in its list ignoring case when given |
| `status` | text | NN | `'active'` | `CHECK (status IN ('active','retired'))` |
| `retired_at` | timestamptz | null | (none) | `CHECK ((status = 'retired') = (retired_at IS NOT NULL))` |
| `retired_by` | uuid | null | (none) | **FK →** `profiles.id` |
| `created_at` / `updated_at` | timestamptz | NN | `now()` | `updated_at` trigger-maintained |
| `created_by` / `updated_by` | uuid | null | (none) | **FK →** `profiles.id` |

Unique key `(list_key, id)`: a later table links to an item with a two-column foreign key (for example `brand_list text CHECK (brand_list = 'brands')` plus `brand_id`), so the database refuses an item from another list. Items are retired, never deleted.

### 11.5 Functions

| Function | Security | Purpose |
|---|---|---|
| `list_settings()` | definer, stable, `authenticated` | Requires `settings.view`. Every setting with the name of who last changed it |
| `list_setting_history(p_setting_id, p_limit, p_offset)` | definer, stable, `authenticated` | Requires `settings.view`. A setting's versions, newest first, with who changed each and which is current; page size 1–100 |
| `update_setting(p_setting_id, p_value, p_request_id)` | definer, `authenticated` | Requires `settings.update`. Checks the type and range (`22023` if outside it), saves the value and a version, writes `setting.changed`. Returns false and writes nothing when the value is already current |
| `restore_setting_version(p_version_id, p_request_id)` | definer, `authenticated` | Requires `settings.update`. Puts an earlier version's value back, checked against **today's** range, as a new `restored` version; writes `setting.restored` |
| `list_lists()` | definer, stable, `authenticated` | Requires `settings.view`. Each list with its number of active and retired items |
| `create_list_item(p_list_key, p_name, p_code, p_request_id)` | definer, `authenticated` | Requires `lists.update` (or, since migration 32, `lists.update_marketing` for the marketing lists, §16). Trims and checks the name and code; `23505` if the name or code is taken in that list; writes `list_item.created` |
| `update_list_item(p_item_id, p_name, p_code, p_request_id)` | definer, `authenticated` | Requires `lists.update`. Rename or change the code, same checks; returns false when nothing changed; writes `list_item.updated` |
| `retire_list_item(p_item_id, p_request_id)` / `restore_list_item(…)` | definer, `authenticated` | Requires `lists.update`. Returns false when the item already has that status; writes `list_item.retired` / `list_item.restored` |
| `private.setting_integer(p_key, p_fallback)` | invoker, stable, not granted to clients | A whole-number setting, or the fallback if it is missing or unreadable. Used by `temporary_password_lifetime()` and `my_account_state()` |
| `private.apply_setting(…)`, `private.check_list_item(…)`, `private.set_list_item_status(…)` | not granted to clients | Shared steps of the functions above |

## 12. Role editing (built, migration 21)

Roles & Permissions became editable on 2026-12-21 (OD-2, ERD D20). No new tables: roles and their permissions stay in §3–§5, and the history is `audit_logs` (§7.1, `role.*`).

| Function | Security | Purpose |
|---|---|---|
| `create_role(p_name, p_description, p_copy_from, p_request_id)` | definer, `authenticated` | Requires `roles.update`. Trims and checks the name (1–100 characters, unique ignoring case: `23505`) and description (up to 300). The key is made from the name and kept unique; `is_system = false`. With `p_copy_from`, the new role starts with that role's permissions (`P0002` if it does not exist). Writes `role.created`; returns the id |
| `update_role(p_role_id, p_name, p_description, p_request_id)` | definer, `authenticated` | Requires `roles.update`. Rename or change the description, same checks; returns false when nothing changed; writes `role.updated` |
| `set_role_permissions(p_role_id, p_permission_keys, p_version, p_request_id)` | definer, `authenticated` | Requires `roles.update`. Sets exactly the given permissions. Refused for the editor's own role (`42501`), a retired role (`22023`), an unknown key (`22023`), or when `p_version` is not the role's current `updated_at` (`40001`, changed by someone else). Returns false when nothing changed; writes `role.permissions_changed` |
| `restore_role_permissions(p_history_id, p_request_id)` | definer, `authenticated` | Requires `roles.update`. Puts back the permissions the role had **just before** a `role.permissions_changed` or `role.permissions_restored` entry (`P0002` for any other entry). Same own-role and retired-role rules; writes `role.permissions_restored` |
| `retire_role(p_role_id, p_request_id)` / `restore_role(…)` | definer, `authenticated` | Requires `roles.update`. Retire is refused for the editor's own role (`42501`) and while users hold the role (`23514`, "Move the N users…"). Returns false when the role already has that status; writes `role.retired` / `role.restored` |
| `list_role_history(p_role_id, p_limit, p_offset)` | definer, stable, `authenticated` | Requires `roles.view`. One role's `role.*` entries, newest first, with readable detail, who did it and whether it can be restored; page size 1–100 |
| `private.assert_role_admins_remain()` | not granted to clients | Run after every permission change and retire/restore: refuses (`23514`) if no active user would keep `roles.assign` (`assert_admin_remains`, ERD D5) or `roles.update` |
| `private.assert_not_own_role(…)`, `private.apply_role_permissions(…)`, `private.check_role(…)`, `private.new_role_key(…)`, `private.role_permission_keys(…)`, `private.set_role_status(…)`, `private.permission_labels(…)` | not granted to clients | Shared steps of the functions above |

---

## 13. Campaigns (built, migrations 23, 24, 26, 28, 29, 34 and 35)

The first slice of M2 (tracker M2-1 to M2-3), built on 2026-12-22 from the Marketing requirements of 2026-12-21 and the product owner's decisions (OD-48; OD-33, OD-34 and OD-35 interim). **Clients have no direct access to the three tables:** RLS is on with no policies and no grants, and every read and write goes through the functions in §13.5, which check the caller's permissions and leave out budgets they may not see. Campaigns are never deleted: they end as closed or cancelled.

### 13.1 `campaigns`

| Column | Type | Rules | Meaning |
|---|---|---|---|
| `id` | uuid | **PK** | |
| `code` | text | **NN**, **UK**, `CMP-YYYY-NNN` | Given on creation: the year in Asia/Manila and the next number that year (CMP-2026-001). Never changes |
| `name` | text | **NN**, trimmed, 1–200 | The only field needed to save a draft |
| `brand_id` | uuid | FK `list_items` (Brands) | With `brand_list = 'brands'`: the two-column foreign key refuses an item from another list (ERD D18) |
| `campaign_type_id` | uuid | FK `list_items` (Campaign types) | Same pattern, `type_list = 'campaign_types'` |
| `objective` | text | up to 2,000 | Written per campaign (OD-35 interim) |
| `target_audience` | text | up to 1,000 | Who the campaign is for, in words. Industries and regions are chosen as tags (§13.2) |
| `start_date`, `end_date` | date | end ≥ start | |
| `owner_id` | uuid | **NN**, FK `profiles` | One owner (no team, following the Marketing document). Must be an active user whose role can create campaigns |
| `budget_amount` | numeric(14,2) | ≥ 0 | **One amount** (OD-33 interim). Hidden by the read functions from callers without budget access; never written to the change history; cannot change once the campaign is approved |
| `currency_id` | uuid | FK `list_items` (Currencies) | `currency_list = 'currencies'`. Migration 23 adds Philippine Peso (PHP) and US Dollar (USD) |
| `target_leads`, `target_mqls`, `target_sqls`, `target_won_deals` | integer | ≥ 0 | Expected results: a **fixed set** (OD-34 interim) |
| `target_revenue` | numeric(14,2) | ≥ 0 | Expected revenue, in the campaign's currency |
| `status` | text | **NN**, default `draft` | `draft`, `pending_approval`, `approved`, `closed`, `cancelled` (§13.4) |
| `submitted_at`, `submitted_by` | timestamptz, uuid | FK `profiles` | Last submission |
| `decided_at`, `decided_by`, `decision_note` | timestamptz, uuid, text | note up to 1,000 | Last approval or rejection. On approval on submission, the note says why |
| `closed_at`, `closed_by` | timestamptz, uuid | set exactly when `status = 'closed'` | |
| `actual_spend` | numeric(14,2) | ≥ 0 | From the post-campaign review, when the person closing can see the budget |
| `actual_leads` | integer | ≥ 0 | From the post-campaign review |
| `review_results`, `review_learnings` | text | up to 4,000 each | The post-campaign review ("What happened", "Learnings") |
| `cancelled_at`, `cancelled_by`, `cancel_reason` | timestamptz, uuid, text | set exactly when `status = 'cancelled'`; reason up to 1,000 | |
| `created_at`, `created_by`, `updated_at`, `updated_by` | | `created_by` **NN** | `updated_at` is also the version used to refuse a save over someone else's newer change |

Indexes: `status`, `owner_id`, `created_by`, `created_at desc`.

### 13.2 `campaign_list_items`

A campaign's **channels, target industries and target regions**: one row per chosen item.

| Column | Type | Rules | Meaning |
|---|---|---|---|
| `campaign_id` | uuid | **PK** part, FK `campaigns` | |
| `list_key` | text | **PK** part; `channels`, `industries` or `regions` | |
| `item_id` | uuid | **PK** part; FK (`list_key`, `item_id`) → `list_items` | The two-column key refuses an item from the wrong list |
| `created_at` | timestamptz | | |

A retired list item stays on the campaigns that already use it (shown as "retired"); it cannot be newly chosen.

### 13.3 `campaign_status_changes`

The status timeline shown on the campaign's Timeline tab.

| Column | Type | Rules | Meaning |
|---|---|---|---|
| `id` | uuid | **PK** | |
| `campaign_id` | uuid | **NN**, FK `campaigns` | |
| `from_status` | text | | Empty for the first row (created as a draft) |
| `to_status` | text | **NN** | |
| `note` | text | up to 1,000 | The rejection or cancellation reason, the approval note, or why it was approved on submission |
| `changed_by`, `changed_at` | uuid, timestamptz | | |

### 13.4 Statuses and rules

| From | To | Who | Rule |
|---|---|---|---|
| (new) | `draft` | `campaigns.create` | Only the name is needed. People with `campaigns.update` may choose the owner; others own what they create |
| `draft` | `pending_approval` | whoever can edit the draft | **Submit** checks every required field: brand, objective, target audience, at least one channel, both dates, the five expected results, and the budget and currency when the submitter can set the budget |
| `draft` | `approved` | submitter with `campaigns.approve`, or a budget below the threshold | **Approved on submission** (decision B; Campaign approval threshold setting, default 0 = every campaign needs approval, OD-48). Recorded as submitted, then approved, with the reason as the note |
| `pending_approval` | `approved` / `draft` | `campaigns.approve` (Marketing Director) | Approving needs a budget and currency; rejecting needs a reason and sends the campaign back to draft. The Marketing Manager has no `campaigns.approve` |
| `approved` | `closed` | `campaigns.close`, or the creator | Needs the post-campaign review: actual leads, results, learnings, and the actual spend when the person can see the budget |
| `draft`, `pending_approval`, `approved` | `cancelled` | `campaigns.close`, or the creator | Needs a reason |

**Editing.** A draft: its owner or creator (with `campaigns.create`), or anyone with `campaigns.update`. Waiting for approval or approved: only `campaigns.update`. Closed and cancelled campaigns cannot be changed. The budget cannot change after approval.

**Seeing.** `campaigns.view`: every campaign. `campaigns.view_own`: only campaigns the person owns or created. **Budgets:** `campaigns.view_budgets` sees every budget it can see; `campaigns.manage_own_budget` sees and sets the budget of its own campaigns. Hidden and missing campaigns look the same ("not found").

### 13.5 Functions

All `security definer`, `search_path = ''`, `EXECUTE` granted to `authenticated` only. Every change writes its `campaign.*` change-history entry (§7.1) in the same transaction.

| Function | Purpose |
|---|---|
| `create_campaign(p_fields, p_request_id)` | Requires `campaigns.create`. Gives the code, saves the draft, writes `campaign.created` and the first timeline row; returns the id |
| `update_campaign(p_campaign_id, p_fields, p_version, p_request_id)` | Saves the fields sent (unknown fields are refused); refused when `p_version` is not the campaign's current `updated_at` (changed by someone else). Leaves the budget alone when the caller cannot set it. Writes `campaign.updated` with the names of the fields that changed |
| `submit_campaign(p_campaign_id, p_request_id)` | §13.4; returns `pending_approval` or `approved` |
| `decide_campaign(p_campaign_id, p_approve, p_note, p_request_id)` | Requires `campaigns.approve`; approve or reject (§13.4) |
| `close_campaign(p_campaign_id, p_review, p_request_id)` / `cancel_campaign(p_campaign_id, p_reason, p_request_id)` | §13.4. Since migration 28 the review's actual spend is the total of the recorded actual costs (§13.7); a typed `actual_spend` is ignored |
| `list_campaigns(p_search, p_status, p_brand_id, p_owner_id, p_waiting_for_me, p_limit, p_offset)` | The Campaigns list: only the campaigns the caller may see; search by code or name; filters; "waiting for my approval"; page size 1–100. Returns `budget_visible` and leaves `budget_amount` empty where the caller may not see it. Since migration 28 also `spend_used` (committed + actual, not voided), empty without budget access |
| `get_campaign(p_campaign_id)` | One campaign with the names of its brand, type, currency, owner and tags, its timeline, and what the caller may do with it (edit, submit, approve, close, set the budget). Since migration 28 also `spend` (committed and actual totals and every cost, voided ones included), only with budget access, and `can.record_spend`. Since migration 29 also `results` (totals and rates, totals by channel, and the monthly rows) for anyone who can see the campaign, and `can.record_results` (§13.8) |
| `list_campaign_owners()` | Requires `campaigns.update`: the people who can own a campaign |
| `list_campaign_options()` (migrations 24, 28) | The active items of the lists a campaign uses (brands, campaign types, currencies, channels, industries, regions, and expense categories since migration 28), for anyone who can see or create campaigns. The lists themselves stay readable only with `settings.view` |
| `private.campaign_visible`, `campaign_budget_visible`, `campaign_can_set_budget`, `campaign_can_edit`, `campaign_can_end`, `can_own_campaigns`, `campaign_for_change`, `record_campaign_status` and the field parsers | Not granted to clients. The rules in §13.4 |

### 13.6 Reference data

- **Permissions:** the eight `campaigns.*` permissions and their starting grants: [permission-matrix.md](permission-matrix.md).
- **Setting:** Campaign approval threshold (`campaigns.approval_threshold`, integer, default 0, 0 to 1,000,000,000; OD-48).
- **Lists:** currencies PHP and USD (migration 23); the 12 campaign types (migration 26, §11 note); the **Expense categories** list with the proposal's 8 examples (migration 28), to be confirmed with Finance (task M0-3).

### 13.7 `campaign_expenses` (migration 28)

One row per cost recorded against a campaign's budget (tracker M2-4). Never deleted: a mistake is voided with a reason. RLS on, no policies, no grants: read and written only through the functions below (ERD D25).

| Column | Type | Null | Default | Rules |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `campaign_id` | uuid | NN | (none) | **FK →** `campaigns.id` `ON DELETE RESTRICT` |
| `category_list` / `category_id` | text / uuid | NN | `'expense_categories'` | **FK →** `list_items (list_key, id)`: an item of the Expense categories list |
| `kind` | text | NN | (none) | `committed` (agreed, not yet paid) or `actual` (paid or invoiced) |
| `amount` | numeric(14,2) | NN | (none) | More than 0, up to 999,999,999,999.99. In the campaign's currency. **Never in the change history** |
| `spent_on` | date | NN | (none) | The cost's date; the date paid once marked as paid |
| `description` | text | NN | (none) | 1 to 200 characters, trimmed. Not in the change history |
| `created_at` / `created_by` | timestamptz / uuid | NN | `now()` | Who recorded it |
| `paid_at` / `paid_by` | timestamptz / uuid | null | (none) | Set when a committed cost is marked as paid (it is then `actual`) |
| `voided_at` / `voided_by` / `void_reason` | timestamptz / uuid / text | null | (none) | All three or none; reason 1 to 1,000 characters |

**Rules (product owner, 2026-12-28):**
- **Who sees spend:** anyone who can see the campaign's budget (`campaign_budget_visible`). Others see no spend at all.
- **Who records spend** (add, mark as paid, void): anyone who can set the campaign's budget (`campaign_can_set_budget`): the owner or creator with `campaigns.manage_own_budget`, or someone with `campaigns.update` and `campaigns.view_budgets`. No new permissions; Interns have none.
- **When:** only while the campaign is **approved** (from approval until close or cancel).
- **Totals:** committed and actual, voided costs left out. "Used" = committed + actual.
- **90% alert:** at 90% of the budget used, "90% of budget used" shows on the campaign page and as a tag in the Campaigns list (approved campaigns, people with budget access); above 100%, "Over budget". **On screen only**: the application sends no email; notifications come with that module.
- **Closing:** the review's actual spend is the total of the actual costs.
- Recording a cost does not change the campaign's `updated_at`, so a Details form open at the same time stays valid.

| Function | Purpose |
|---|---|
| `add_campaign_expense(p_campaign_id, p_fields, p_request_id)` | Adds a cost (`category_id`, `kind`, `amount`, `spent_on`, `description`); lists any missing fields; returns its id; `campaign.expense_added` |
| `mark_campaign_expense_paid(p_expense_id, p_fields, p_request_id)` | A committed cost becomes actual: `spent_on` (date paid) required, `amount` optional (the amount paid); `campaign.expense_paid` |
| `void_campaign_expense(p_expense_id, p_reason, p_request_id)` | Voids a cost with a reason; it stays listed and stops counting; `campaign.expense_voided` |
| `private.campaign_spend(p_campaign_id)` | Committed and actual totals, voided costs left out. Not granted to clients |
| `private.expense_for_change`, `private.write_expense_audit` | Not granted to clients. Load and check a cost for a change; write its change-history entry without amounts |

### 13.8 `campaign_channel_results` (migration 29)

What a campaign got on each of its channels, one row per channel per month, **typed in by hand** from each platform's own reports (tracker M2-4). Integration or import waits for the proposal's discussion point 16 (which channels can give reliable data, and how). RLS on, no policies, no grants: read and written only through the functions below (ERD D26).

| Column | Type | Null | Default | Rules |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `campaign_id` | uuid | NN | (none) | **FK →** `campaigns.id` `ON DELETE RESTRICT` |
| `channel_list` / `channel_id` | text / uuid | NN | `'channels'` | **FK →** `list_items (list_key, id)`: an item of the Channels list. Saving requires it to be one of the campaign's channels |
| `month` | date | NN | (none) | The first day of the month. **UK** with `campaign_id` and `channel_id` |
| `reach` | integer | null | (none) | Unique people reached, as the platform reports it. 0 to 1,000,000,000; not more than `impressions` when both are given |
| `impressions` | integer | null | (none) | Times the content was shown |
| `clicks` | integer | null | (none) | Clicks on links or ads |
| `engagements` | integer | null | (none) | Likes, comments, shares, replies |
| `registrations` | integer | null | (none) | Sign-ups, for webinars and seminars |
| `created_at` / `created_by` | timestamptz / uuid | NN | `now()` | Who entered it first |
| `updated_at` / `updated_by` | timestamptz / uuid | NN | `now()` | Who saved it last |

At least one of the five figures is required (not every platform gives all of them).

**Rules (product owner, 2026-12-28):**
- **Who sees results:** anyone who can see the campaign. They are counts, not budget data.
- **Who enters them:** `campaigns.update` (any campaign), or `campaigns.create` on a campaign one owns or created (Interns included). No new permissions; the Administrator and Management have none.
- **When:** only while the campaign is **approved**. Final figures are entered before closing; a closed campaign does not change.
- **Month:** within the campaign's dates and not after the current month (Asia/Manila).
- Saving a channel and month again replaces its figures; saving it with every figure empty removes it.
- Saving results does not change the campaign's `updated_at`, so a Details form open at the same time stays valid.

**Rates, worked out by the database** (proposal §4.2 and the Marketing requirements' KPI table). A rate's totals count only the rows that have both of its figures; reach is added up across channels and months, so one person can be counted more than once.

| Rate | Formula | Shown |
|---|---|---|
| Engagement rate | engagements ÷ reach × 100 | Always. The proposal's formula; reach or impressions is to be confirmed by Marketing (OD-55) |
| Click-through rate | clicks ÷ impressions × 100 | Always |
| Cost per click | actual spend ÷ clicks | Campaign level only; only with budget access |
| Cost per lead | actual spend ÷ actual leads | Closed campaigns; only with budget access. The leads count is the review's actual leads until the Leads module exists |
| Registration-to-lead rate | actual leads ÷ registrations × 100 | Closed campaigns |

| Function | Purpose |
|---|---|
| `save_campaign_results(p_campaign_id, p_fields, p_request_id)` | Saves one channel's figures for one month (`channel_id`, `month` as YYYY-MM, and `reach`, `impressions`, `clicks`, `engagements`, `registrations`, each a whole number or null). Returns the row's id, or null when removed. Writes `campaign.results_saved` or `campaign.results_removed`; nothing when no figure changed |
| `private.campaign_results(p_campaign, p_see_budget)` | The `results` part of `get_campaign`. Not granted to clients |
| `private.campaign_can_record_results`, `private.campaign_rate`, `private.campaign_count_text` | Not granted to clients. Who may enter results; a percentage to 2 decimals; a count for the change history |

### 13.9 `campaign_links` (migration 34)

A campaign's **tracking links**: the destination address with UTM tags, one link for each ad, post or email (proposal M2; tracker M2-8). Form Studio and Leads read the tags later, so an inquiry from the link is tied to the campaign and channel (proposal M3). RLS on, no policies, no grants: read and written only through the functions below (ERD D28).

| Column | Type | Null | Default | Rules |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `campaign_id` | uuid | NN | (none) | **FK →** `campaigns.id` `ON DELETE RESTRICT` |
| `label` | text | NN | (none) | 1 to 100 characters, trimmed. Which ad, post or email |
| `channel_list` / `channel_id` | text / uuid | NN | `'channels'` | **FK →** `list_items (list_key, id)`. Creating requires one of the campaign's channels |
| `medium_list` / `medium_id` | text / uuid | NN | `'link_mediums'` | **FK →** `list_items (list_key, id)`: an active item of Link mediums |
| `destination` | text | NN | (none) | The page the link opens: `https://`, a host name, no spaces, up to 2,000 characters |
| `utm_source` | text | NN | (none) | The channel's code, or its name, as a tag (lower case, dashes) |
| `utm_medium` | text | NN | (none) | The medium's code, or its name, as a tag |
| `utm_campaign` | text | NN | (none) | The campaign code in lower case (`cmp-2026-001`); a rename does not change it |
| `utm_content` | text | NN | (none) | The label as a tag. **UK** with `campaign_id`, `utm_source` and `utm_medium` (retired links included) |
| `utm_term` | text | null | (none) | Optional keyword (Google Ads), up to 100 characters; percent-encoded in the address |
| `url` | text | NN | (none) | The finished address: the destination's own parameters kept (old `utm_` ones dropped), the tags, then its `#` part |
| `status` | text | NN | `'active'` | `active` or `retired`. Never deleted: leads will point to links |
| `created_at` / `created_by` | timestamptz / uuid | NN | `now()` | Who created it |
| `retired_at` / `retired_by` | timestamptz / uuid | null | (none) | Set together while retired |

**Rules (product owner, 2026-12-29, OD-58):**
- **Tags are made by the database** and kept as made: renaming a channel or medium later does not change a link already in use.
- **Who sees links:** anyone who can see the campaign. **Who creates, retires and restores them:** the same people as channel results (`campaigns.update`, or `campaigns.create` on a campaign one owns or created). No new permissions; Management and the Administrator have none.
- **When:** draft, pending approval and approved, so links are ready on launch day. A closed or cancelled campaign's links don't change.
- Links don't change the campaign's `updated_at`.
- **Not built yet:** short links that count clicks, QR codes and allowed destination domains (they need a public redirect page, a company short domain and a privacy check).

| Function | Purpose |
|---|---|
| `create_campaign_link(p_campaign_id, p_fields, p_request_id)` | `label`, `channel_id`, `medium_id`, `destination`, `term` (optional). Returns the id. `23505` when the campaign already has a link with the same source, medium and label tag (a retired one: restore it). Writes `campaign.link_created` |
| `set_campaign_link_retired(p_link_id, p_retired, p_request_id)` | Retires or restores a link; false when it already was. Writes `campaign.link_retired` or `campaign.link_restored` |
| `get_campaign` | Since migration 34 also returns `links` (retired ones included) and `can.manage_links` |
| `private.utm_slug`, `private.url_encode`, `private.campaign_link_url`, `private.campaign_link_for_change` | Not granted to clients. A tag value; percent-encoding; the finished address; a link and its campaign, locked, with the access and status checks |

**Link mediums** (new list, kept by the Marketing Director, §16): Social (unpaid posts) `social`, Paid social `paid_social`, Paid search `cpc`, Email `email`, Display ads `display`, Referral `referral`, QR code `qr`. The code is the tag.

### 13.10 Duplicating and templates (migration 35)

**Duplicate a campaign** (`duplicate_campaign`): a new draft from any campaign the caller can see, in any status, owned by the caller. Copies the brand, type, objective, target audience, channels, industries, regions and targets, and the budget and currency when the caller can see that campaign's budget. **Not copied:** dates (set for the new run), costs, channel results, tracking links, the timeline, notes and the review. Retired list values are left off and named in the result. Needs `campaigns.duplicate` and `campaigns.create`.

#### `campaign_templates`

A reusable starting point: no dates, budget or owner. RLS on, no policies, no grants (ERD D29).

| Column | Type | Null | Default | Rules |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `name` | text | NN | (none) | 1 to 100 characters, trimmed. **UK** on `lower(name)`, retired templates included |
| `description` | text | null | (none) | Up to 500 characters |
| `brand_list` / `brand_id` | text / uuid | NN / null | `'brands'` | **FK →** `list_items (list_key, id)` |
| `type_list` / `campaign_type_id` | text / uuid | NN / null | `'campaign_types'` | **FK →** `list_items (list_key, id)` |
| `objective`, `target_audience` | text | null | (none) | As on `campaigns` (2,000 and 1,000 characters) |
| `target_leads`, `target_mqls`, `target_sqls`, `target_won_deals`, `target_revenue` | integer / numeric(14,2) | null | (none) | 0 or more |
| `source_code` | text | null | (none) | The campaign it was saved from, for reference |
| `status` | text | NN | `'active'` | `active` or `retired`. Never deleted |
| `created_at` / `created_by`, `updated_at` / `updated_by` | timestamptz / uuid | NN | `now()` | |
| `retired_at` / `retired_by` | timestamptz / uuid | null | (none) | Set together while retired |

#### `campaign_template_list_items`

| Column | Type | Null | Rules |
|---|---|---|---|
| `template_id` | uuid | NN | **PK** part; **FK →** `campaign_templates.id` |
| `list_key` | text | NN | `channels`, `industries` or `regions` |
| `item_id` | uuid | NN | **PK** part; **FK →** `list_items (list_key, id)` |

| Function | Purpose |
|---|---|
| `duplicate_campaign(p_campaign_id, p_name, p_request_id)` | Returns `{ id, code, dropped }`. Writes `campaign.created` with `duplicated_from` |
| `save_campaign_as_template(p_campaign_id, p_name, p_description, p_request_id)` | `campaigns.duplicate`. Returns `{ id, dropped }`; `23505` when the name is taken (a retired one: restore it). Writes `campaign.template_created` |
| `update_campaign_template(p_template_id, p_name, p_description, p_request_id)` | Rename and description; false when nothing changed. Writes `campaign.template_updated` |
| `set_campaign_template_retired(p_template_id, p_retired, p_request_id)` | Retire or restore; false when it already was. Writes `campaign.template_retired` / `_restored` |
| `list_campaign_templates(p_include_retired)` | Active templates for `campaigns.create`; retired ones too for `campaigns.duplicate` |
| `create_campaign_from_template(p_template_id, p_fields, p_request_id)` | `campaigns.create`; `p_fields`: `name`, and `owner_id` with `campaigns.update`. Active templates only (`P0002` otherwise). Returns `{ id, code, dropped }`. Writes `campaign.created` with `template` |
| `get_campaign` | Since migration 35 also returns `can.duplicate` |
| `private.campaign_new_draft`, `campaign_new_name`, `campaign_template_name`, `campaign_copy_fields` | Not granted to clients |

No template editor: to change a template's contents, save a new one from an updated campaign and retire the old one (product owner, 2026-12-29, OD-59).

---

## 14. Change History speed safeguards (built, migration 25)

No new tables. So that Change History stays fast as `audit_logs` grows (2026-12-23):

- **Index:** `audit_logs_occurred_at_id_idx (occurred_at desc, id desc)` replaces `audit_logs_occurred_at_idx`, matching the screen's newest-first order.
- **Cap:** `list_audit_logs` counts and pages through at most **1,000** matches. When more match, `total_count` is 1,001 and the screen shows "1,000+" with a note to narrow the search. Names and readable details are worked out only for the rows on the page.
- **Default range:** the screen shows the **last 30 days** unless the person picks dates or "Show all dates" (this is the screen's default, not a database rule).
- Same function signature and grants as before.

---

## 15. User position (built, migration 27)

The **role** says what someone can do in CIM CRM; the **position** is their job title in the office. Two people can share a role and have different positions. The position is information only: it never grants or removes access (product owner, 2026-12-28; OD-53).

- **Storage:** `profiles.position` (§2). NULL means the position **follows the role**: screens show the current role's name.
- **Default:** a new user's position starts as the chosen role's name. The New user form fills it in when a role is chosen; it can be changed before saving.
- **Typed by hand:** stored and kept when the role changes.
- **Back to following:** emptying the field, or typing the role's own name (any capitals), stores NULL.
- **Role change:** a position that follows the role moves with it, and the `user.role_changed` entry records that ("…; position moves with the role"). A typed position equal to the new role's name goes back to following the role.
- **Who changes it:** `users.update`, like the display name. No new permission.
- **Existing users:** no data change needed; each shows their role's name until a position is typed.
- **Suggestions:** `list_position_suggestions()` offers positions already in use and the active role names, so titles stay consistent without a separate list to manage.

## 16. The marketing lists (built, migrations 32 and 33)

Migrations 30 and 31 let people type new list values on campaign forms, as suggestions reviewed by the Director and Manager, with a duplicate check and merging. **Migration 32 removed all of that** (product owner's decision 2026-12-28, OD-57): new values are not typed on forms. Staff ask the Marketing Director, who adds them on Settings & Lists, so duplicates are kept out at the source.

**Campaign forms:** Brand, Campaign type, Channels, Industries and Regions are search boxes over the list (type to find; the names that start with what was typed come first). Nothing can be added from the form.

**Who changes which list:**

| Who | Permission | Lists |
|---|---|---|
| Administrator | `lists.update` | Every list. Currencies and Expense categories are kept by the Administrator only, because they feed budgets and spend (product owner, 2026-12-29) |
| Marketing Director | `lists.update_marketing` (new, migration 32) | Brands, Campaign types, Channels, Industries, Link mediums (since migration 34), Reasons (since migration 33) and Regions: add, rename, retire and restore. Settings & Lists opens on the Lists tab only, with these seven lists (`list_lists` and RLS) |
| Everyone else, the Manager included | none | Read the active values through `list_campaign_options` |

**Nothing is deleted on screen:** values and roles are retired, so what was used stays readable on old campaigns and in user histories.

**Data clean-up** (2026-12-28, product owner): retired values and roles were deleted once by a data patch run on the test project, not by a migration: two retired brands and the retired Marketing Staff role, none of them used. The patch writes a `list_item.deleted` or `role.deleted` system entry before each delete; since migration 32 `list_audit_logs` names a deleted value or role from that entry, so its earlier entries still say what they were about and can be found by name.

**Removed by migration 32:** `list_items.needs_review` and `merged_into`; the tables `list_item_aliases` and `list_item_distinct_pairs`; the permission `lists.review`; `add_list_value`, `keep_list_value`, `merge_list_value`, `mark_list_values_distinct`, `get_list_review` and their private helpers.

| Function | Purpose |
|---|---|
| `create_list_item`, `update_list_item`, `retire_list_item`, `restore_list_item` | Same signatures as migration 19; since migration 32 `lists.update`, or `lists.update_marketing` for the marketing lists (`private.require_list_editor`) |
| `list_lists()` | Every list with `settings.view`; the marketing lists with `lists.update_marketing` |
| `list_campaign_options()` | Dropped and created again: back to `list_key, id, name, code` |
| `list_audit_logs(…)` | Same signature; names deleted list values and roles from their deleted entry |
| `private.list_is_marketing`, `require_list_editor` | Not granted to clients. Migration 33 adds `reasons` to `list_is_marketing` and to the two marketing-list read policies |
