# M1A Migration Plan

| | |
|---|---|
| Status | **v4 (2026-12-18).** Migrations 1–19 are applied to the **test** database (live does not exist yet, OD-9). v4 adds migrations 14–19, the automated database tests and their place in the deployment order. v3 (2026-12-14): seed scripts in `supabase/seed/`; §5 explains how future modules add their own migrations (kickoff §5.4) |
| Tooling | Supabase CLI migrations in `supabase/migrations/` are the single source of truth. No dashboard-only schema changes (kickoff §5) |

## 1. Migration order

Each step is one timestamped migration file, small enough to review on its own.

| # | Migration | Contents | Depends on |
|---|---|---|---|
| 1 | `m1a_extensions_and_helpers` | `private` schema (not exposed by the Data API); `private.set_updated_at()` trigger function | (none) |
| 2 | `m1a_profiles` | `profiles` table, constraints, indexes, RLS enabled (no policies yet = deny all) | 1 |
| 3 | `m1a_roles_permissions` | `roles`, `permissions`, `role_permissions`, RLS enabled | 1 |
| 4 | `m1a_user_roles` | `user_roles` + partial unique index, RLS enabled | 2, 3 |
| 5 | `m1a_audit_logs` | `audit_logs`, immutability triggers (UPDATE, DELETE, TRUNCATE), revoked privileges, `private.write_audit()`, `log_audit_event()` | 2 |
| 6 | `m1a_authorization_functions` | `current_user_can_act()`, `has_permission()`, `user_has_permission()`, `my_permissions()`, `assert_admin_remains()`, `temporary_password_lifetime()`, `temporary_password_expired()`, `my_account_state()` | 2–4 |
| 7 | `m1a_rls_policies` | All SELECT policies (data dictionary §9); revoke all table privileges from `service_role` | 6 |
| 8 | `m1a_auth_triggers_and_hook` | `handle_auth_user_created()` / `handle_auth_user_updated()` on `auth.users`; `custom_access_token_hook()` with its grants to `supabase_auth_admin`. **Turning the hook on is configuration, not SQL:** the dashboard (Auth › Hooks) for the test and live projects (and `supabase/config.jsonc` if a local stack is ever used). It goes on the deployment checklist | 2, 4, 5, 6 |
| 9 | `m1a_admin_rpcs` | Role assignment, deactivate/reactivate, profile update, temporary-password reset marker + grants | 5–7 |
| 10 | `m1a_seed_roles_permissions` | Six roles, seven permissions, Administrator grants. **Reference data, so it goes in a migration, not `seed.sql`**: it must exist in every environment, including live | 3 |
| 11 | `m1a_provisioning_role_key` | **Forward fix to 8:** account creation also accepts `role_key` instead of `role_id`, because the bootstrap script (secret key, no table access) cannot look up role ids | 8, 10 |
| 12 | `m1a_provisioning_on_update` | **Forward fix to 8 and 11:** Supabase Auth inserts a new user first and adds `app_metadata` in a following update, so the insert-time triggers refused every account. Setup moves to a before-update trigger; a deferred constraint trigger refuses, at commit, any account left without a profile. The insert-time functions are dropped (ERD D6) | 8, 11 |
| 13 | `m1a_password_reset_allowed` | `password_reset_allowed(email)` for the Forgot password Server Function, `service_role` only: unknown and deactivated accounts get no reset email (kickoff §7.3) | 2 |
| 14 | `m1a_list_users` | `list_users()`: search, filters, sorting and paging for the Users list, in the database | 6 |
| 15 | `m1a_user_detail` | `get_user_detail()`, `list_user_history()`; sessions that started before the current temporary password are reported by `my_account_state()` and refused by the access token hook (ERD D19) | 6, 8, 9 |
| 16 | `m1a_user_history_filter` | `list_user_history()` gains a filter: all, changes, sign-in activity | 15 |
| 17 | `m1a_change_history` | `list_audit_logs()` for the Change History screen (date range in the reader's time zone, event, about, done by, paging); `private.audit_detail()` readable details | 5, 15 |
| 18 | `m1a_session_state` | **Forward fix to 15:** Supabase Auth deletes a user's sessions when an Administrator sets a new password, so the session lookup found nothing. `private.session_state()`; `my_account_state()` also reports `session_ended` | 15 |
| 19 | `m1a_settings_and_lists` | `settings`, `setting_versions`, `lists`, `list_items` with RLS; `settings.view`, `settings.update`, `lists.update` (Administrator); the settings and list functions; `temporary_password_lifetime()` and `my_account_state()` read the settings; Settings and Lists in the change history. Built ahead of kickoff §4.2 (OD-45) | 5, 6, 17 |
| 20 | `m1a_marketing_roles` | **Reference data:** the Marketing team's roles (OD-5): adds Marketing Director, Marketing Specialist, Marketing Associate and Marketing Intern, describes and orders every role, retires Marketing Staff (stops if a user still holds it), and gives Management the four view permissions. No schema change | 10, 19 |
| 21 | `m1a_roles_editor` | Editable Roles & Permissions (OD-2, ERD D20): `permissions.label`, unique role names, `roles.update` (Administrator), `create_role`, `update_role`, `set_role_permissions`, `restore_role_permissions`, `retire_role`, `restore_role`, `list_role_history`; `role.*` change-history details and the Roles filter in `list_audit_logs` | 5, 6, 17, 19, 20 |
| 22 | `m1a_list_values` | **Reference data:** the list values from the Marketing requirements (2026-12-21): 19 Brands, 20 Channels (the lead sources), 5 Industries, and a new **Regions** list with 6 values. Adds only names the list doesn't have (case ignored, retired items included); no change-history entries. Reasons, Campaign types and Currencies are left for the team to add on screen | 19 |
| 23 | `m2_campaigns` | **M2 Campaigns** (tracker M2-1 to M2-3): `campaigns`, `campaign_list_items`, `campaign_status_changes`, RLS on with no client access; the eight `campaigns.*` permissions and their starting grants (permission matrix v6); the Campaign approval threshold setting (default 0, OD-48); PHP and USD currencies; the campaign functions (create, update, submit, decide, close, cancel, list, get, owners) with the approval rules; `campaign.*` change-history events, the Campaigns filter and readable details in `list_audit_logs` (ERD D21–D23; data dictionary §13) | 5, 6, 17, 19, 21 |
| 24 | `m2_campaign_options` | `list_campaign_options()`: the active items of the six lists the campaign form uses, for anyone who can see or create campaigns (the lists themselves stay readable only with `settings.view`) | 19, 23 |
| 25 | `m1a_change_history_speed` | Change History speed safeguards: `audit_logs (occurred_at desc, id desc)` index replaces the `occurred_at` index; `list_audit_logs` counts and pages through at most 1,000 matches and works out names and details only for the page shown. Same signature and grants (data dictionary §14) | 17, 23 |
| 26 | `m2_campaign_types` | **Reference data:** the 12 campaign types from the product owner (2026-12-23): Webinar, Seminar, Workshop, Forum, Paid Ads, Email Marketing, Product Launch, Promotion, Trade Show, Telemarketing, SEO, Other. Same rules as 22: adds only names the list doesn't have (case ignored, retired items included), no codes, no change-history entries. Rows 23 to 25 are added with the campaign documents | 19, 22 |
| 27 | `m1a_user_position` | The user's **position** (job title, OD-53, ERD D24): `profiles.position` (NULL = follows the role's name), `update_user_position` (`users.update`), `list_position_suggestions`; `assign_user_role` moves a following position with the role and records it in the same entry; new accounts may carry a position; `list_users` and `get_user_detail` return it (dropped and created again, same arguments and grants); `user.position_changed` detail in `audit_detail` (data dictionary §15) | 2, 9, 12, 14, 15, 23 |
| 28 | `m2_campaign_expenses` | **Spend against budget** (tracker M2-4, ERD D25): `campaign_expenses` (RLS on, no client access); the **Expense categories** list with the proposal's 8 examples (to be confirmed with Finance; added only where missing, no change-history entries); `add_campaign_expense`, `mark_campaign_expense_paid`, `void_campaign_expense`; `close_campaign` takes the actual spend from the recorded actual costs; `list_campaigns` (dropped and created again, same arguments) returns `spend_used`; `get_campaign` returns `spend` and `can.record_spend`; `list_campaign_options` adds expense categories; `campaign.expense_*` details in `audit_detail` (data dictionary §13.7) | 19, 23, 24, 27 |
| 29 | `m2_campaign_channel_results` | **Channel results** (tracker M2-4, ERD D26): `campaign_channel_results` (RLS on, no client access), one row per campaign, channel and month; `save_campaign_results` (save, update, or remove with every figure empty); `get_campaign` returns `results` (totals, rates, by channel, monthly rows) and `can.record_results`; `campaign.results_*` details in `audit_detail` (data dictionary §13.8) | 23, 28 |
| 30 | `m1a_list_values_review` | **List values from forms and their review** (ERD D27, OD-57): the `lists.review` permission (Administrator, Marketing Director, Marketing Manager); `list_items.needs_review` and `merged_into`; `list_item_aliases`, `list_item_distinct_pairs` (RLS on); `add_list_value`, `get_list_review`, `keep_list_value`, `merge_list_value`, `mark_list_values_distinct`; `list_lists` also for reviewers; `list_campaign_options` (dropped and created again) returns other names; `list_item.*` details in `audit_detail` (data dictionary §16) | 19, 23, 29 |
| 31 | `m1a_list_value_suggestions` | **Values from forms become suggestions** (OD-57, data dictionary §16): `add_list_value` adds for list owners and suggests for everyone else (result `suggested`); `list_campaign_options` (dropped and created again) returns `mine`; `audit_detail` reads "…, suggested from a form" | 30 |
| 32 | `m1a_marketing_lists` | **Values are no longer typed on forms** (OD-57, data dictionary §16): removes migration 30 and 31's functions, tables, columns and `lists.review`; adds `lists.update_marketing` (Marketing Director: the five marketing lists); `list_lists`, `list_campaign_options`, `audit_detail`, `list_audit_logs` changed (deleted values and roles named from their deleted entry, for the data patch that deletes retired values) | 31 |
| 33 | `m1a_reasons_marketing_list` | **Reasons joins the marketing lists** (product owner 2026-12-29, data dictionary §16): `private.list_is_marketing` and the two marketing-list read policies include `reasons`; the descriptions of `lists.update` (every list, including Currencies and Expense categories) and `lists.update_marketing` updated. No grants change | 32 |
| 34 | `m2_campaign_tracking_links` | **Tracking links** (tracker M2-8, OD-58, data dictionary §13.9): `campaign_links`; the Link mediums list (a marketing list); `create_campaign_link`, `set_campaign_link_retired`; `get_campaign` (links, `can.manage_links`), `list_campaign_options`, `audit_detail`, `list_is_marketing` and the marketing-list read policies changed. No new permissions | 33 |
| 35 | `m2_campaign_duplicate_templates` | **Duplicate a campaign and templates** (tracker M2-7, OD-59, data dictionary §13.10): permission `campaigns.duplicate` (Director, Manager); `campaign_templates`, `campaign_template_list_items`; `duplicate_campaign`, `save_campaign_as_template`, `update_campaign_template`, `set_campaign_template_retired`, `list_campaign_templates`, `create_campaign_from_template`; `get_campaign` (`can.duplicate`), `audit_detail`, `list_audit_logs` (templates named) changed | 34 |

## 2. Seed strategy

| Data | Where | Environments |
|---|---|---|
| Roles, permissions, `role_permissions` | Migration 10 (idempotent `INSERT … ON CONFLICT (key) DO NOTHING`); the Marketing roles and Management's grants in migration 20 (idempotent) | All |
| Test users, one per role (fake names on a reserved test domain such as `example.test`) | Script in `supabase/seed/` (kickoff §3.1) using the Auth Admin API, so the triggers run exactly as in production. **Not written yet**; needed for the check with a test account per role (tracker M1-5) | Local / test only, **never live** |
| Settings (two rows with their starting versions) and the six lists (no items) | Migration 19 (idempotent) | All |
| The Regions list and the starting list values from the Marketing requirements | Migration 22 (idempotent; never re-adds a retired item) | All |
| First (bootstrap) Administrator | `pnpm bootstrap:admin` (`supabase/seed/bootstrap-admin.mjs`): asks for the email and display name in the terminal, generates a 16-character temporary password, creates the account with `role_key: administrator`, and shows the password once (`createUser` with provisioning data and no actor). The provisioning trigger accepts a missing actor **only while `profiles` is empty**. The bootstrap admin must change the temporary password at first sign-in like everyone else, **within 24 hours** (OD-12). If it expires, use Forgot password: the script cannot run again once `profiles` has a row | Each environment once |

**Changing the matrix later:** on screen since migration 21 (Administration › Roles & Permissions), recorded in Change History. **Adding a role, or retiring one:** on screen too. **Adding a permission** (e.g. `campaigns.view` when Campaigns is built): a migration inserting the row with its `label`, and any default grants.

## 3. Rollback / forward-fix approach

- **Forward-fix by default.** Applied migrations are never edited. A mistake is corrected by a new migration.
- Before **live** migrations, confirm a recent backup exists (OD-10: Pro backups on live; until then the free-plan practice in [open-decisions.md](../decisions/open-decisions.md) note B). Apply to the test project first. The automated database tests (`pnpm test`) must pass before any migration is applied anywhere.
- Destructive changes are split into two releases: stop using the column, then drop it later.
- `supabase db reset` is for local development only, never against the test or live projects.

## 4. Deployment order (per environment)

1. Run the automated database tests (`pnpm test`; section 6) → 2. dry run (`pnpm exec supabase db push --remote --dry-run`), then apply (`--remote --yes`; CLI 3.x targets a local stack unless `--remote` is given) → 3. confirm the custom access token hook is turned on → 4. push the app to `main`: GitHub Actions runs the checks, tests and build, and Vercel deploys → 5. smoke test sign-in and the forced password change. The database goes first; each migration must stay compatible with the app version already running.

## 5. How future modules add their own migrations

- **Nothing for future modules yet.** The base system is migrations 1–18; migration 19 adds Settings & Lists, which every later module will use. Placeholder pages read no data and have no tables (kickoff §4.2, §8.3).
- **When a module is approved:**
  - Design its tables in detail, starting from [erd-draft-full-system.md](erd-draft-full-system.md) and its review.
  - Add new timestamped migrations with the module's prefix (for example `campaigns_tables`, `campaigns_rls`, `campaigns_seed_permissions`).
  - Never edit the base-system migrations.
- **Every module migration:**
  - enables RLS on each new table;
  - adds narrowly scoped policies that use `has_permission()` and `current_user_can_act()`;
  - links owners and actors to `profiles.id`;
  - writes audited changes to `audit_logs` with new `<domain>.<event>` actions.
- **Permissions and navigation:** the module's permission keys are inserted as seed rows in a migration. The module's registry entry in `src/config/modules.ts` then changes from `coming_soon` to `available` and gets its `permission` key.

## 6. Automated database tests

- **Where:** `supabase/tests/*.test.mjs`, run with `pnpm test` (Node's built-in test runner).
- **How:** each file builds a throwaway PostgreSQL database in memory ([PGlite](https://pglite.dev)) with a small stand-in for the Supabase parts the migrations use (`auth.users`, `auth.sessions`, `auth.uid()`, `auth.jwt()` and the client roles), applies the migrations in order, and runs checks as different users. No Supabase project and no real data are used.
- **What:** constraints and the append-only change history; the authorization functions; account creation, the access token hook and the seed; the Users list; the user page, history search and session checks; the user change rules; Row Level Security (what each kind of user can read, and that no client role can write any table directly); Settings & Lists. 514 checks at v4.
- **When:** on every push and pull request, with lint, type checks and a build (`.github/workflows/ci.yml`). Before applying a migration, run them locally.
- **Every new migration** adds or updates tests in the same change.
