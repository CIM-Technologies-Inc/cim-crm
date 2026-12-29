# Base-System Entity Relationship Diagram

| | |
|---|---|
| Scope | Base system (kickoff §5.1): users, roles, permissions, change history. **Plus Settings & Lists**, built ahead of kickoff §4.2 by the product owner's decision on 2026-12-17 (OD-45), **and Campaigns** (M2, migrations 23, 24, 26, 28 and 29; D21–D23, D25, D26). **Plus the user's position** (migration 27, D24) |
| Status | **v4 (2026-12-18).** v3 was approved by the team on 2026-12-14 (kickoff §13 review gate). **Built:** migrations 1–19 are applied to the test database and covered by automated tests (`supabase/tests/`, run on every push). v4 records what was built after approval: the Settings & Lists tables (D17, D18) and the ending of old sessions after an Administrator reset (D19). The v4 additions need the team's review |
| Sources | Kickoff (2026-12-14) §4, §5, §6, §7; Proposal §13.1, §10.2 (background) |
| Whole system | [erd-draft-full-system.md](erd-draft-full-system.md): all future modules as a draft. This file is the final base-system part |
| Related | [data-dictionary.md](data-dictionary.md), [permission-matrix.md](permission-matrix.md), [migration-plan.md](migration-plan.md), [../decisions/open-decisions.md](../decisions/open-decisions.md) |

### Changes after v4 (2026-12-28)

- Migration 35 adds **templates**: `campaign_templates`, `campaign_template_list_items` (D29), and duplicating a campaign. This addition needs the team's review.
- Migration 34 adds **tracking links**: `campaign_links` (D28) and the Link mediums list. This addition needs the team's review.
- Migration 30 added **list values from forms and their review**: `list_items.needs_review` and `merged_into`, `list_item_aliases`, `list_item_distinct_pairs` (D27). **Migration 32 removed them again** (D27): the Marketing Director keeps the marketing lists.
- Migration 29 adds **channel results**: `campaign_channel_results` (D26). This addition needs the team's review.
- Migration 28 adds **spend against budget**: `campaign_expenses` (D25) and the Expense categories list. This addition needs the team's review.
- Migration 27 adds `profiles.position`, the user's job title, separate from their role (OD-53, D24). This addition needs the team's review.

### Changes after v4 (2026-12-22 and 2026-12-23)

- Migration 23 adds **Campaigns**: `campaigns`, `campaign_list_items` and `campaign_status_changes` (D21–D23), the eight `campaigns.*` permissions, the Campaign approval threshold setting and the PHP and USD currencies. Migration 24 adds the form choices function. Migration 26 loads the 12 campaign types. These additions need the team's review.
- Migration 25 speeds up Change History: a new `audit_logs (occurred_at desc, id desc)` index and a cap of 1,000 counted matches. No table changes.

### Change after v4 (2026-12-21)

- Migration 20 adds the Marketing team's roles and retires Marketing Staff (OD-5). Data only: no table or column changes.
- Migration 22 adds the Regions list and loads the starting list values from the Marketing requirements (D18). Data only.
- Migration 21 makes roles editable on screen (OD-2, D20): `permissions.label`, a unique role name, `roles.update`, and the role functions. No new tables.

### Changes in v4 (2026-12-18)

- Added `settings`, `setting_versions`, `lists` and `list_items` (migration 19; D17, D18).
- D8 and D16 updated with what testing showed: Supabase Auth deletes a user's sessions when an Administrator sets a new password, and the temporary-password lifetime now comes from a setting.
- D19: sessions that started before the current temporary password are ended (migrations 15, 18).

### Changes from draft v1 (2026-12-10)

Accounts are now **created by the Administrator with a temporary password** that the user must change at first sign-in. There are no invitations. So:
- removed the `user_invitations` table and the `invited` status;
- added `profiles.must_change_password`, `profiles.password_changed_at` and a short-lived temporary-password-reset marker;
- permission `users.invite` is now `users.create`.

## 1. Diagram

`auth.users` is owned by Supabase Auth and is shown only so the links are clear. CIM CRM does not create or change its columns.

```mermaid
erDiagram
    AUTH_USERS ||--|| PROFILES : "identity for"
    PROFILES ||--o{ USER_ROLES : "is assigned"
    ROLES ||--o{ USER_ROLES : "is assigned to"
    ROLES ||--o{ ROLE_PERMISSIONS : "grants"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "is granted by"
    PROFILES |o--o{ PROFILES : "created by"
    PROFILES |o--o{ AUDIT_LOGS : "acts in (actor_id)"
    SETTINGS ||--o{ SETTING_VERSIONS : "history and restore"
    PROFILES |o--o{ SETTING_VERSIONS : "changed by"
    SETTING_VERSIONS |o--o{ SETTING_VERSIONS : "restored from"
    LISTS ||--o{ LIST_ITEMS : "contains"
    PROFILES |o--o{ LIST_ITEMS : "created, retired by"
    PROFILES ||--o{ CAMPAIGNS : "owns (one owner)"
    LIST_ITEMS |o--o{ CAMPAIGNS : "brand, campaign type, currency"
    CAMPAIGNS ||--o{ CAMPAIGN_LIST_ITEMS : "channels, industries, regions"
    LIST_ITEMS ||--o{ CAMPAIGN_LIST_ITEMS : "is chosen in"
    CAMPAIGNS ||--o{ CAMPAIGN_STATUS_CHANGES : "timeline"
    CAMPAIGNS ||--o{ CAMPAIGN_EXPENSES : "costs"
    LIST_ITEMS ||--o{ CAMPAIGN_EXPENSES : "expense category"
    PROFILES ||--o{ CAMPAIGN_EXPENSES : "recorded by"
    CAMPAIGNS ||--o{ CAMPAIGN_CHANNEL_RESULTS : "results"
    LIST_ITEMS ||--o{ CAMPAIGN_CHANNEL_RESULTS : "channel"
    CAMPAIGNS ||--o{ CAMPAIGN_LINKS : "tracking links"
    LIST_ITEMS ||--o{ CAMPAIGN_LINKS : "channel, medium"
    CAMPAIGN_TEMPLATES ||--o{ CAMPAIGN_TEMPLATE_LIST_ITEMS : "channels, industries, regions"
    LIST_ITEMS ||--o{ CAMPAIGN_TEMPLATES : "brand, type"
    PROFILES |o--o{ CAMPAIGN_STATUS_CHANGES : "changed by"

    AUTH_USERS {
        uuid id PK "Supabase-owned"
        text email
        text encrypted_password "never read by CIM CRM"
        jsonb raw_app_meta_data "server-only"
        timestamptz last_sign_in_at
        timestamptz banned_until
    }

    PROFILES {
        uuid id PK,FK "= auth.users.id"
        text email UK "lowercase copy of auth email"
        text display_name
        text position "null = follows the role's name"
        text status "active | deactivated"
        boolean must_change_password "default true"
        timestamptz password_changed_at
        timestamptz temp_password_set_at "null = no temporary password"
        uuid pending_temp_password_by FK
        timestamptz pending_temp_password_at
        timestamptz deactivated_at
        uuid deactivated_by FK
        timestamptz created_at
        uuid created_by FK
        timestamptz updated_at
        uuid updated_by FK
    }

    ROLES {
        uuid id PK
        text key UK "e.g. administrator"
        text name
        text description
        boolean is_active
        boolean is_system
        smallint sort_order
        timestamptz created_at
        timestamptz updated_at
    }

    PERMISSIONS {
        uuid id PK
        text key UK "e.g. users.create"
        text module "e.g. users"
        text action "e.g. create"
        text description
        timestamptz created_at
    }

    ROLE_PERMISSIONS {
        uuid role_id PK,FK
        uuid permission_id PK,FK
        timestamptz created_at
        uuid created_by FK
    }

    USER_ROLES {
        uuid id PK
        uuid user_id FK
        uuid role_id FK
        timestamptz assigned_at
        uuid assigned_by FK
        timestamptz revoked_at "null = current"
        uuid revoked_by FK
    }

    AUDIT_LOGS {
        uuid id PK
        timestamptz occurred_at
        text actor_type "user | system | anonymous"
        uuid actor_id FK
        text action "e.g. user.role_changed"
        text resource_type "e.g. user"
        uuid resource_id
        text summary
        jsonb changes "safe before/after"
        jsonb metadata
        text request_id
    }

    SETTINGS {
        uuid id PK
        text key UK "e.g. session.idle_timeout_hours"
        text name
        text description
        text value_type "integer (for now)"
        jsonb value
        text unit "e.g. hours"
        numeric min_value
        numeric max_value
        smallint sort_order
        timestamptz updated_at
        uuid updated_by FK
    }

    SETTING_VERSIONS {
        uuid id PK
        uuid setting_id FK
        jsonb value
        jsonb previous_value
        text change_kind "initial | changed | restored"
        uuid restored_from FK
        timestamptz changed_at
        uuid changed_by FK
    }

    LISTS {
        text key PK "e.g. brands"
        text name
        text description
        smallint sort_order
    }

    LIST_ITEMS {
        uuid id PK
        text list_key FK
        text name "unique in its list, any case"
        text code "optional, unique in its list"
        text status "active | retired"
        timestamptz retired_at
        uuid retired_by FK
        timestamptz created_at
        uuid created_by FK
        timestamptz updated_at
        uuid updated_by FK
    }

    CAMPAIGNS {
        uuid id PK
        text code UK "CMP-YYYY-NNN"
        text name
        uuid brand_id FK "Brands list"
        uuid campaign_type_id FK "Campaign types list"
        text objective
        text target_audience
        date start_date
        date end_date
        uuid owner_id FK
        numeric budget_amount "one amount (OD-33)"
        uuid currency_id FK "Currencies list"
        integer target_leads "and MQLs, SQLs, won deals"
        numeric target_revenue
        text status "draft | pending_approval | approved | closed | cancelled"
        timestamptz decided_at "and submitted, closed, cancelled"
        numeric actual_spend "post-campaign review"
        integer actual_leads
        text review_results
        text review_learnings
        timestamptz created_at
        uuid created_by FK
        timestamptz updated_at "version for saves"
    }

    CAMPAIGN_LIST_ITEMS {
        uuid campaign_id PK,FK
        text list_key PK "channels | industries | regions"
        uuid item_id PK,FK
    }

    CAMPAIGN_STATUS_CHANGES {
        uuid id PK
        uuid campaign_id FK
        text from_status
        text to_status
        text note "reason or approval note"
        uuid changed_by FK
        timestamptz changed_at
    }

    CAMPAIGN_EXPENSES {
        uuid id PK
        uuid campaign_id FK
        uuid category_id FK "expense_categories item"
        text kind "committed | actual"
        numeric amount "campaign's currency"
        date spent_on
        text description
        uuid created_by FK
        timestamptz paid_at "null = not marked paid"
        timestamptz voided_at "null = counts"
        text void_reason
    }

    CAMPAIGN_CHANNEL_RESULTS {
        uuid id PK
        uuid campaign_id FK
        uuid channel_id FK "channels item"
        date month "first day; one row per channel per month"
        int reach
        int impressions
        int clicks
        int engagements
        int registrations
        uuid updated_by FK
    }

    CAMPAIGN_LINKS {
        uuid id PK
        uuid campaign_id FK
        text label
        uuid channel_id FK "channels item"
        uuid medium_id FK "link_mediums item"
        text destination "https://"
        text utm_source
        text utm_medium
        text utm_campaign
        text utm_content "UK with campaign, source, medium"
        text utm_term "null"
        text url "finished address"
        text status "active | retired"
        uuid created_by FK
    }

    CAMPAIGN_TEMPLATES {
        uuid id PK
        text name UK "case ignored"
        text description
        uuid brand_id FK
        uuid campaign_type_id FK
        text objective
        text target_audience
        int target_leads
        numeric target_revenue
        text source_code
        text status "active | retired"
    }

    CAMPAIGN_TEMPLATE_LIST_ITEMS {
        uuid template_id PK, FK
        text list_key "channels | industries | regions"
        uuid item_id PK, FK
    }
```

The diagram leaves the other `*_by` audit columns unlinked so it stays readable. All of them reference `profiles.id`. See the data dictionary.

## 2. Key design decisions

| # | Decision | Reason |
|---|---|---|
| D1 | `profiles.id` **is** `auth.users.id` (1:1, `ON DELETE RESTRICT`). No password, hash or token columns anywhere in `public`. | Kickoff §5.1. `RESTRICT` stops someone from hard-deleting a user in the dashboard while history still points to them; deactivation is the supported path. |
| D2 | `profiles.email` is a lowercase **copy** of the Auth email, kept in sync by a trigger on `auth.users`. | The `auth` schema is not exposed to the API, so User Management needs the email in `public` to search, sort and paginate in the database (company-standards §6). |
| D3 | `user_roles` keeps history (`revoked_at`). A **partial unique index** on `user_id WHERE revoked_at IS NULL` allows only one current role. | Kickoff §5.1. To allow several roles later, change one index; no code or table rewrite. |
| D4 | Roles and permissions are **seeded rows** with stable `key`s. Code checks permission keys only. Each later module's keys (for example `campaigns.view`) are new seed rows, nothing else. | Kickoff §2.2, §4.3, §6.1. |
| D5 | **"Administrator" for the last-administrator rule is defined by permission:** at least one *active* user must always hold `roles.assign` through an *active* role. | Lets the rule hold without checking role names in code. **Needs confirmation (OD-13).** |
| D6 | **Account creation is one atomic step inside Auth's own transaction.** The server checks `can("users.create")` and then calls the Auth Admin API `createUser` (email confirmed, temporary password). It puts the actor, display name, role and request ID in **`app_metadata`**, which users cannot write. Supabase Auth saves a new user in two steps in one transaction: it **inserts** the row with only provider data, then **updates** it to add the caller's `app_metadata` (read in the Supabase Auth source, `internal/api/admin.go`, and seen as the refused bootstrap on the test project, 2026-12-14; migration 12). So a **before-update** trigger on `auth.users`, firing only when `crm_provisioning` is present and only for an account with no profile yet, re-checks the actor's permission, removes that data from `app_metadata` (it never appears in tokens) and creates the profile (`must_change_password = true`), the role assignment and the `user.created` audit row. A **deferred constraint trigger** on insert runs at commit and refuses any account that still has no profile. If anything fails, the Auth user is not created either. | Kickoff §7.1, §5.3 (transaction boundaries). No half-created users and no cleanup code. |
| D7 | **Admin-created only is also enforced in the database.** The commit-time check (D6) rejects any Auth user that was not set up from the server's provisioning data in `app_metadata`. The one exception is the bootstrap Administrator, accepted only while `profiles` is empty. | If public sign-up were switched on by mistake in the dashboard, no account could be created. Users can edit their own `user_metadata` but not `app_metadata`. |
| D8 | **`must_change_password` follows the real password, not a client request.** A trigger on `auth.users` reacts when `encrypted_password` changes. On a normal change (the forced "Set your password" page or the forgot-password flow) it clears the flag, sets `password_changed_at` and writes an audit row. An Administrator's temporary-password reset first sets a short-lived marker (`pending_temp_password_by/_at`) through an RPC, so the trigger can tell it apart: it sets the flag back to `true` and audits the reset instead. | Kickoff §6.3: "a user cannot clear their own flag except by actually changing their password". No client can update `profiles`; the only way to clear the flag is a real password change in Auth. Existing sessions of a user whose temporary password is reset are locked to "Set your password" at once by D9, and ended as described in D19. **Seen in testing (2026-12-17):** when an Administrator sets a new password, Supabase Auth deletes all of that user's sessions; their access token still works for up to an hour, which D19 covers. |
| D9 | Every RLS policy and RPC requires **`current_user_can_act()`** = profile `active` **and** `must_change_password = false`. A user who still has a temporary password can read only their own profile. | Kickoff §9: such a user "cannot call protected server actions or read protected data until it is changed". The database enforces this, not just proxy. |
| D10 | All admin writes after creation (assign role, deactivate, reactivate, update profile, start a temporary-password reset) go through **PostgreSQL functions called by RPC**. Each one checks the permission, applies the protection rules, changes the data **and** writes the audit row in one transaction. | Kickoff §5.3. supabase-js has no client-side transactions. |
| D11 | `audit_logs` is append-only. RLS has no update/delete policies, privileges are revoked, and a trigger raises on `UPDATE`/`DELETE`/`TRUNCATE` (this also blocks the service role). Rows are written only by `SECURITY DEFINER` functions. | Kickoff §5.3, §9. A future approved retention purge (OD-8) would need its own reviewed migration. |
| D12 | `audit_logs.action` is free text with a format check (`<domain>.<event>`), with no FK to an event-type table. | Kickoff §4.3, §5.1: later-module events are added without a schema change. A later feature (for example a workflow) can react to user status and role changes by reading these events or the tables' own triggers. Nothing in the base system blocks that. |
| D13 | Status values are `text` + `CHECK` constraints, not PostgreSQL `ENUM`s. | Easy to change later. |
| D14 | No IP address or user-agent columns in `audit_logs`. | Personal data under RA 10173. **Open decision OD-14.** |
| D15 | Temporary passwords are generated on the server with a cryptographic random generator by default, or entered by the Administrator (kickoff §7.4). Either way they must follow the password rules, are shown once, and are never stored, logged, audited or emailed. The new password must differ from the temporary one; Supabase Auth refuses a password change to the same password, and Slice B tests confirm this. | Kickoff §7.1, §7.4, §9. |
| D16 | **An unchanged temporary password expires.** `temp_password_set_at` is set when a temporary password is issued (account creation or an Administrator reset) and cleared when the user sets their own password. `CHECK (must_change_password = (temp_password_set_at IS NOT NULL))` keeps the two in step. The lifetime comes from **one function, `temporary_password_lifetime()`**, which since migration 19 reads the **Temporary password expiry** setting (24 hours by default, D17); nothing else changed. **Enforcement:** (1) a Supabase Auth **custom access token hook** refuses to issue or refresh a session when the temporary password has expired and the sign-in method is `password` or `token_refresh` (it also refuses deactivated accounts and accounts without a profile). It allows `recovery`, so Forgot password still lets the user choose their own password. (2) Proxy checks `my_account_state()`, so an open session ends at expiry. (3) The sign-in page shows "Your temporary password has expired. Please contact the Administrator." An Administrator reset sets a new start time. | OD-12 (decided 2026-12-14). The hook makes the database the authority: a client calling Supabase directly still cannot get a session with an expired temporary password. Hook behaviour ([docs](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook)) and its availability on the free plan are **verified by tests in Slice B**. If the hook is unavailable, (2) and (3) still apply, and the gap is documented. |
| D17 | **Settings are rows with typed, range-checked values and a full version history.** Each setting has a `key`, a `value_type` (only `integer` for now), an allowed range and a unit. Every change adds a `setting_versions` row (old and new value, who, when). **Restore** puts an earlier value back as a *new* version, so nothing is overwritten. Changes go only through `update_setting` / `restore_setting_version` (`settings.update`), which check the range and write the audit row in the same transaction. The rest of the system reads values through `private.setting_integer(key, fallback)`, which returns the built-in default if a value is missing or unreadable. Two settings exist: Idle sign-out (8 h, allowed 1–24) and Temporary password expiry (24 h, allowed 1–72). | Tracker M1-7; kickoff §4.2 said the two values "can move into a settings screen later". The allowed ranges are **proposed and need team confirmation (OD-45)**. A new setting is one row added by migration. |
| D18 | **One table holds the items of every editable list.** `lists` names each list (Brands, Channels, Industries, Reasons, Campaign types, Currencies, and Regions from migration 22); `list_items` holds the items, tagged with `list_key`. Names, and codes when given, are unique within a list ignoring case, **retired items included**. Items are **retired and restored, never deleted**. A unique key on `(list_key, id)` lets a later table use a two-column foreign key, so the database refuses an item from the wrong list. The lists started **empty**; migration 22 loads the values from the Marketing requirements. | Tracker M1-8. Replaces the draft's one table per list (whole-system ERD §2.1): one screen and one set of functions serve every list, and a new list is one row of data. Fields only one list needs (brand groups, currency rates) are added when their module needs them. |
| D19 | **A session that started before the user's current temporary password is ended.** `my_account_state()` reports it (`session_superseded`) and the proxy ends it with "An administrator reset your password"; the access token hook refuses to refresh it. A session that Supabase Auth has already deleted is reported as `session_ended` and also ended. A first sign-in is never affected, because the temporary password is always set before that session starts. | Kickoff §7.4 (sign the user out after a reset). Supabase Auth cannot sign out a user by id from the server; migrations 15 and 18. |
| D20 | **Roles and their permissions are edited on screen, through functions only** (`roles.update`). Clients still cannot write the tables. Rules: (1) **nobody changes their own current role** (its permissions, or retiring it), so an editor can neither lock themselves out nor give themselves more; (2) after every change **someone active can still assign roles and edit roles** (D5 extended to `roles.update`); (3) a role **with users cannot be retired**; (4) a permission change names the role's `updated_at` it was based on and is **refused if someone else changed the role first**; (5) roles are **never deleted**. Every change is a `role.*` entry in `audit_logs` holding the full permission set before and after, so an earlier set can be put back from the history. Changes apply on the users' next request, because permissions are checked live and are not stored in the sign-in token. | OD-2 (decided 2026-12-21, migration 21). The history needs no new table: `audit_logs` is already append-only (D11). Rule (1) means the Administrator role itself changes only through another role that holds `roles.update`, or by migration. |
| D21 | **A campaign's budget and expected results are columns on `campaigns`**: one budget amount with a currency, and a fixed set of five expected figures (leads, MQLs, SQLs, won deals, revenue). One owner, **no team**. The objective is written per campaign. | Interim answers to OD-33, OD-34 and OD-35, built this way for the team's review; the Marketing document does not use teams. If budget lines, target rows or plan links are needed later, they become new tables (the draft's `campaign_budgets`, `campaign_targets`, `plan_objectives`) without changing what exists. |
| D22 | **A campaign's channels, industries and regions are rows of one link table, `campaign_list_items`**, using the two-column foreign key to `list_items` (D18), so the database refuses an item from the wrong list. Brand, type and currency use the same two-column key on `campaigns`. | One table and one save path for all three tag lists, like D18 for the lists themselves. A retired item stays on campaigns that use it. |
| D23 | **Campaigns are read and written only through functions**; the tables have RLS on, no policies and no grants. The functions check who may see or change each campaign (all, or only their own), hide budgets from people who may not see them, write every status change to `campaign_status_changes` and every change to `audit_logs` in the same transaction, and never write budget amounts to the change history. Campaigns are never deleted: they end as closed or cancelled. | Budgets must be hidden per person (OD-48 notes, decision C), which column-level RLS cannot do cleanly. The approval rules (Director approves; approved on submission for someone who can approve, or below the approval threshold; budget locked after approval) are enforced in the database, not only on screen. |
| D24 | **A user's position is a column on `profiles`, and NULL means it follows the role.** The screens show the typed position or, when none, the current role's name, so a new user starts with the role's name and moves with role changes until a position is typed. Typing the role's name or nothing stores NULL again. The position never affects access. | The product owner's rule (OD-53): "the position is the role by default; I can change it". Storing NULL instead of a copy of the role's name keeps role renames and role changes in step with no extra updates, and needs no backfill. Typed text with suggestions instead of a list, because the default is the role's name (data dictionary §15) |
| D25 | **Costs are rows of `campaign_expenses`, committed or actual, never deleted.** A committed cost is marked as paid (it becomes actual) instead of being entered again, so nothing is counted twice; a mistake is voided with a reason and stays listed. Seeing and recording costs follow the campaign's budget rules (D23) with no new permissions, and only while the campaign is approved. The review's actual spend at close is the total of the actual costs. Amounts and descriptions are never written to the change history. | The Marketing requirements (spend in the review, the 90% alert, budget utilization) and the proposal (committed and actual costs, expense categories). Totals come from the rows, so there is no stored total to drift (data dictionary §13.7) |
| D26 | **Channel results are rows of `campaign_channel_results`, one per campaign, channel and month, with five optional counts.** Rates are not stored: the database works them out when the campaign is read, so they always match the figures and a change of formula (for example engagement rate on impressions) needs no data change. Typed in by hand until integrations are decided. | Proposal M2 and §4.2; discussion point 16 still open; product owner 2026-12-28 (OD-55) |
| D27 | **Superseded by migration 32.** Migrations 30 and 31 made values typed on a form list items marked `needs_review`, merged duplicates and remembered other names. Migration 32 removed this: values are added only on Settings & Lists (Administrator: every list; Marketing Director: Brands, Campaign types, Channels, Industries, Regions). **Retire stays the rule; nothing is deleted on screen.** Retired values and roles nothing used were deleted once by a data patch (2026-12-28), with a system change-history entry naming each. | Marketing team's request 2026-12-28; product owner the same day (OD-57) |
| D28 | **Tracking links are rows of `campaign_links`, with the tags made and stored by the database.** Source comes from the channel (its code, or its name), medium from the Link mediums list, campaign from the campaign code and content from the label, so reports group the same way every time and nobody types a tag. The tags are stored as made, so a link already in an ad does not change when a channel or medium is renamed. Links are retired, never deleted, because leads will point to them. | Proposal M2 and M3; product owner 2026-12-29 (OD-58) |
| D29 | **Templates are their own table, `campaign_templates`, not campaigns with a flag.** A template has no dates, budget, owner or status flow, so keeping it apart keeps campaign reports and rules clean. It holds no budget amount because everyone who creates campaigns uses templates. Duplicating copies into a new `campaigns` row and needs no table. | Proposal M2; Marketing requirements (only the Director and Manager copy campaigns); product owner 2026-12-29 (OD-59) |

## 3. What is deliberately not here

- No workflows, notifications, teams, territories, leads or Vtiger tables (kickoff §4.2, §5.1). Campaigns are built (D21–D23), with their approval step inside the campaign functions rather than a general workflow engine, and **no teams** (the Marketing document does not use them). They appear only in the draft, [erd-draft-full-system.md](erd-draft-full-system.md), and are designed in detail when each module is built. Brands, channels, industries, reasons, campaign types and currencies are **list items** (D18), not separate tables.
- No team, brand or territory fields on `profiles` (OD-4).
- No `last_sign_in_at` copy. It is read from `auth.users` by a narrow server-side function, if it is shown at all.
- No other settings yet. Only the two values that already existed are settings (D17); later modules add their own.
