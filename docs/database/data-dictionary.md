# M1A Data Dictionary (DRAFT, for review)

| | |
|---|---|
| Scope | §1–§9: the base-system tables in the `public` schema (full detail), plus the parts of `auth.users` CIM CRM relies on. §10: **DRAFT** future entities, purpose and key fields only |
| Status | **Draft v3 (2026-12-14), awaiting developer review. No schema has been applied.** v3 adds the §10 draft (kickoff §5.4) and the 24-hour temporary-password expiry (`profiles.temp_password_set_at`, four functions, one audit event; ERD D16) |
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
| `raw_app_meta_data -> 'crm_provisioning'` | `{actor_id, display_name, role_id, request_id}` set by the server's `createUser` call. Read **once**, by the before-update trigger that sets the account up (ERD D6), then removed. Users cannot write `app_metadata` |
| `last_sign_in_at` | Optional "last sign-in" column in User Management, read by a server-side function only |
| `banned_until` | Set through the Admin API on deactivation (cleared on reactivation), so Auth itself refuses sign-in and token refresh |

---

## 2. `profiles`

The application profile, one per Auth user (kickoff §5.1). Kept to the minimum until more fields are approved (OD-4).

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | (none) | **PK**. **FK →** `auth.users.id` `ON DELETE RESTRICT` |
| `email` | text | NN | (none) | **UK**. `CHECK (email = lower(email))`, `CHECK (char_length(email) <= 254)` |
| `display_name` | text | NN | (none) | `CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 100)`. Limit is *proposed* |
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
| `name` | text | NN | (none) | Display name, can be renamed |
| `description` | text | null | (none) | |
| `is_active` | boolean | NN | `true` | Retire instead of delete. A retired role grants no permissions and cannot be newly assigned |
| `is_system` | boolean | NN | `true` | System roles and their permissions are read-only in M1A (kickoff §6.2) |
| `sort_order` | smallint | NN | `0` | Display order |
| `created_at` / `updated_at` | timestamptz | NN | `now()` | |

Seed rows: `administrator` (Administrator), `marketing_manager` (Marketing Manager), `marketing_staff` (Marketing Staff), `sales_manager` (Sales Manager), `sales_representative` (Sales Representative), `management` (Management).

## 4. `permissions`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `id` | uuid | NN | `gen_random_uuid()` | **PK** |
| `key` | text | NN | (none) | **UK**. `CHECK (key = module \|\| '.' \|\| action)` |
| `module` | text | NN | (none) | `CHECK (module ~ '^[a-z][a-z_]*$')` |
| `action` | text | NN | (none) | `CHECK (action ~ '^[a-z][a-z_]*$')` |
| `description` | text | NN | (none) | Plain-language meaning shown on Roles & Permissions |
| `created_at` | timestamptz | NN | `now()` | |

Seed rows (kickoff §6.1): `users.view`, `users.create`, `users.update`, `users.deactivate`, `roles.view`, `roles.assign`, `audit_logs.view`. Each later module adds its own keys (for example `campaigns.view`) as new rows (kickoff §4.3).

## 5. `role_permissions`

| Column | Type | Null | Default | Constraints / notes |
|---|---|---|---|---|
| `role_id` | uuid | NN | (none) | **PK (part)**. **FK →** `roles.id` `ON DELETE RESTRICT` |
| `permission_id` | uuid | NN | (none) | **PK (part)**. **FK →** `permissions.id` `ON DELETE RESTRICT` |
| `created_at` | timestamptz | NN | `now()` | |
| `created_by` | uuid | null | (none) | **FK →** `profiles.id`. Null for seed rows |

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
| `user.created` | user | Administrator created the account | `auth.users` provisioning trigger (atomic with creation) | role, display name, status. **No password** |
| `user.temporary_password_reset` | user | Administrator set a new temporary password | `auth.users` update trigger | `must_change_password` false → true |
| `user.password_changed` | user | User set their own password: the first change from a temporary password **or** a forgot-password reset | `auth.users` update trigger | `metadata.was_temporary` (true = "first password change completed") |
| `user.profile_updated` | user | Display name changed | RPC | display name from/to |
| `user.deactivated` / `user.reactivated` | user | Account deactivated / reactivated | RPC | status |
| `user.role_changed` | user | Role changed | RPC | role key from/to |
| `user.email_changed` | system | Auth email changed (OD-15) | `auth.users` update trigger | **no email values**, only the fact |
| `auth.signed_in` / `auth.signed_out` | user | Sign-in / sign-out | server action → `log_audit_event()` | (none) |
| `auth.session_expired` | user | Idle timeout reached and detected by the server, recorded with the user's own session just before it is ended | proxy → `log_audit_event()` | (none) |
| ~~`auth.temporary_password_expired`~~ | (none) | **Not recorded in `audit_logs`** (changed 2026-12-14). The hook refuses the session, but Supabase Auth may roll back the hook's transaction, so a row written there could be lost. Refused sign-ins are kept in Supabase Auth's own logs (OD-14). The sign-in page shows the expired message | (none) | (none) |
| `auth.password_reset_requested` | system | Reset email sent to an **eligible** account (nothing is logged for unknown emails). The server checks the account is active before asking Supabase to send the email | `auth.users` update trigger, when Supabase Auth records that a recovery email was sent (`recovery_sent_at` changes; **verified in Slice B tests**) | (none). No anonymous client access to the change history is needed |
| `auth.password_reset_completed` | user | Reset completed through the "Set new password" page | server action → `log_audit_event()` | (none). Adds context to the `user.password_changed` row the trigger already wrote |

Password events written by the trigger cannot be skipped. A user who changes their password directly through the Auth API, outside our pages, is still recorded and still has the flag cleared. Failed sign-ins are not copied into `audit_logs`; Supabase Auth keeps its own logs (OD-14).

---

## 8. Database functions (M1A)

| Function | Security | Purpose |
|---|---|---|
| `current_user_can_act()` | definer, stable | `auth.uid()` profile is `active` **and** `must_change_password = false` |
| `has_permission(p_key text)` | definer, stable | `current_user_can_act()` + current, active role grants `p_key`. Used by RLS and RPCs |
| `user_has_permission(p_user uuid, p_key text)` | definer, stable, **not granted to clients** | Same check for a given user; used by the provisioning trigger to re-check the creating actor |
| `my_permissions()` | definer, stable | Caller's permission keys, for showing or hiding UI (not a security boundary) |
| `temporary_password_lifetime()` | invoker, stable | **The single source of the temporary-password lifetime**: `interval '24 hours'` now (OD-12). When the Settings module exists, only this function's body changes, to read the Settings table |
| `temporary_password_expired(p_user uuid)` | definer, stable, **not granted to clients** | True when the user still has a temporary password and it is older than the lifetime. Used by the hook and `my_account_state()` |
| `my_account_state()` | definer, stable | The caller's own `status`, `must_change_password` and temporary-password-expired flag. Used by proxy to route to "Set your password" or end the session. Works without `current_user_can_act()`, like reading one's own profile |
| `custom_access_token_hook(event jsonb)` | definer, **granted to `supabase_auth_admin` only** | Supabase Auth hook (ERD D16). Returns an error, so no session is issued, when: the account has **no profile**; the profile is **deactivated** (in addition to the Auth ban); or the temporary password has **expired** and `authentication_method` is `password` or `token_refresh`. Allows `recovery`. Writes nothing. Turned on in the dashboard (Authentication › Hooks) for the test and live projects (deployment checklist) |
| `assign_user_role(user_id, role_id, request_id)` | definer | `roles.assign`; no self-change; active target role; last-administrator rule; revoke + insert; audit |
| `deactivate_user(…)` / `reactivate_user(…)` | definer | `users.deactivate`; no self-deactivation (OD-16); last-administrator rule; audit |
| `update_user_profile(user_id, display_name, request_id)` | definer | `users.update`; audit |
| `begin_temporary_password_reset(user_id, request_id)` / `cancel_temporary_password_reset(user_id)` | definer | `users.update` (OD-25); target active; not self (OD-26); set / clear the pending marker |
| `log_audit_event(p_action, p_request_id)` | definer, **granted to `authenticated` only** | The only client-reachable path into `audit_logs`. A signed-in user records one of four events about **themselves**: `auth.signed_in`, `auth.signed_out`, `auth.session_expired`, `auth.password_reset_completed`. No summary, changes or metadata are accepted from the client |
| `private.write_audit(…)` | invoker, **not granted to clients** | Internal writer for `audit_logs`, used by triggers and admin RPCs |
| `private.require_permission(p_key)` | invoker, not granted to clients | Shared guard for the admin RPCs: returns the caller's id or raises |
| `assert_admin_remains()` | definer | Last-administrator rule (ERD D5), with an advisory lock so two simultaneous changes cannot both pass |
| `private.handle_auth_user_provisioning()` | trigger, `auth.users` **before update**, only when `crm_provisioning` is present | ERD D6/D7 (migration 12): refuse if the account already has a profile; validate the provisioning data (`role_id` or `role_key`; actor holds `users.create`, or bootstrap while `profiles` is empty with a role that grants `roles.assign`; role active); **remove `crm_provisioning` from `app_metadata`** so it never appears in tokens; create the profile (`temp_password_set_at = now()`), the role assignment and the `user.created` audit row |
| `private.require_auth_user_profile()` | **deferred constraint** trigger, `auth.users` after insert, runs at commit | ERD D6/D7: refuse the whole creation if the new account has no profile by commit (public sign-up, invites, social sign-in) |
| `public.password_reset_allowed(p_email text)` | definer, stable, **`service_role` only** (migration 13) | Kickoff §7.3: true only when an **active** account has this email. The Forgot password Server Function asks first and calls Supabase Auth only on true, so unknown and deactivated accounts get no email. Returns yes/no only; not callable from browsers (it would reveal which emails have accounts) |
| `list_users(p_search, p_role_id, p_status, p_sort, p_desc, p_limit, p_offset)` | definer, stable, `authenticated` only (migration 14) | Kickoff §7.4 Users list. Requires `users.view` (checked inside). Search name/email (plain "contains"; `%` and `_` matched literally; max 100 characters), filter by role and status, sort by `name`, `email`, `last_sign_in` or `created`, page size 1-100. Returns the profile fields shown in the list, the current role, `total_count`, and **only `last_sign_in_at` from `auth.users`**. Writes nothing |
| `private.handle_auth_user_updated()` | trigger, `auth.users` update | ERD D8: email sync. Own password change → clear the flag and `temp_password_set_at`, set `password_changed_at`, audit. Administrator reset → set the flag and a new `temp_password_set_at`, audit. Recovery email sent → `auth.password_reset_requested` |

All functions set `search_path = ''` and use schema-qualified names. `EXECUTE` is revoked from `public`/`anon` and granted only where needed.

**Schemas.** Functions that clients never call directly live in the **`private`** schema, which the Supabase Data API does not expose and client roles cannot use: `set_updated_at`, `prevent_audit_log_change`, `write_audit`, `user_has_permission`, `assert_admin_remains`, `temporary_password_lifetime`, `temporary_password_expired`, and the `auth.users` trigger functions. Functions that clients or RLS policies call stay in `public`. Supabase grants `EXECUTE` on new `public` functions and `ALL` on new `public` tables to client roles by default, so every migration revokes them explicitly.

## 9. Row Level Security summary

RLS is enabled on every table. There is no `anon` access. Policies require `current_user_can_act()`, **except** reading one's own profile, which the "Set your password" page needs.

| Table | SELECT | INSERT / UPDATE / DELETE (clients) |
|---|---|---|
| `profiles` | own row (always); all rows with `users.view` | none (RPC / trigger only) |
| `roles` | `roles.view` or `users.view` (the user list shows role names); the caller's own current role | none (migrations only, M1A) |
| `permissions`, `role_permissions` | `roles.view`; own permission keys via `my_permissions()` | none (migrations only, M1A) |
| `user_roles` | own rows; all with `users.view` or `roles.view` | none (RPC / trigger only) |
| `audit_logs` | `audit_logs.view` | none; immutability trigger |

Service-role (server-only) access is used **only** for Auth Admin API calls: `createUser`, `updateUserById` (temporary password, ban/unban) and reading `last_sign_in_at`. It is never used for ordinary table reads or writes. **Migration 7 revokes all table privileges from `service_role`**, so the database enforces this in every environment, whatever the project's default grants (the test project grants none by default; older projects grant all).

The last-administrator rule (`assert_admin_remains`) counts every **active** user whose current, active role grants `roles.assign`, including one who has not yet changed a temporary password, so a newly created Administrator can take over.

---

## 10. DRAFT: future entities (subject to change)

> **DRAFT: subject to change.** This section gives each entity's purpose and key fields only. Types, nullability and constraints are deliberately not set (kickoff §5.2). **No tables are created for any of these now.** The relationships are in [erd-draft-full-system.md](erd-draft-full-system.md). The Q numbers refer to its section 4.

Conventions every entity would follow: a UUID `id`, `created_at`/`updated_at`, and actor columns (`created_by` and similar) that reference `profiles.id`. These are not repeated below. "Typed" means a `*_typed` value next to a list value (S8). *Candidate* means the entity is not in the kickoff's list (Q10).

### 10.1 Settings and lists

| Entity | Purpose | Key fields |
|---|---|---|
| `settings` | Business rules and configuration values | key, module, value, allowed range |
| `setting_versions` | History of each setting, so a value can be restored | setting, version, value, changed by |
| `brands` | Brand list, with brand groups | name, parent brand, active |
| `channels` | Marketing channels | name, active |
| `industries` | Industry list for accounts | name, active |
| `reasons` | Reasons for disqualification, rejection, loss and overrides | category, label, active |
| `campaign_types` | Campaign type list | name, active |
| `currencies` | Currencies in use, with PHP as the base | code, is base |
| `lead_sources` *(candidate)* | Sources within a channel | channel, name, active |
| `lead_stages` *(candidate)* | Configurable lead statuses | code, name, marketing or sales side, order, closed |
| `products` *(candidate)* | Products per brand | brand, name, active |
| `currency_rates` *(candidate)* | Monthly rate to PHP | currency, month, rate |

### 10.2 Planning

| Entity | Purpose | Key fields |
|---|---|---|
| `marketing_plans` | A plan for a period | period type, period start, status, owner |
| `plan_objectives` | What the plan aims to achieve (Q5) | plan, objective, typed objective |
| `plan_targets` | Numeric targets per period, person, brand or segment (Q2) | plan, objective, metric, target value, person, brand, segment |

### 10.3 Campaigns

| Entity | Purpose | Key fields |
|---|---|---|
| `campaigns` | A marketing campaign | campaign code, name, plan, type (+ typed), objective (+ typed), brand (+ typed), status, start and end dates |
| `campaign_owners` | People responsible for a campaign | campaign, owner (or typed name for a person without an account), primary |
| `campaign_budgets` | Budget for a campaign (Q3) | campaign, amount, currency |
| `campaign_expenses` | Committed and actual spend | campaign, expense category, committed or actual, amount, currency, date, recorded by |
| `expense_categories` | Expense category list | name, active |
| `campaign_targets` | Expected results for a campaign (Q4) | campaign, metric, target value |
| `campaign_channels` | Channels a campaign runs on | campaign, channel (+ typed) |
| `channel_results` | Reach and engagement per channel and period | campaign channel, period, reach, impressions, clicks, engagements |
| `tracking_links` | Tagged links that attribute visits and forms to a campaign | campaign, channel, UTM values, destination URL |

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
