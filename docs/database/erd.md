# Base-System Entity Relationship Diagram (for review)

| | |
|---|---|
| Scope | Base system (kickoff §5.1): users, roles, permissions, change history. This is the only part built now |
| Status | **v3 approved by the team on 2026-12-14** (kickoff §13 review gate). No schema has been applied yet. v3 adds the 24-hour temporary-password expiry (D16, OD-12) and updates source references to the kickoff of 2026-12-14 |
| Sources | Kickoff (2026-12-14) §4, §5, §6, §7; Proposal §13.1, §10.2 (background) |
| Whole system | [erd-draft-full-system.md](erd-draft-full-system.md): all future modules as a draft. This file is the final base-system part |
| Related | [data-dictionary.md](data-dictionary.md), [permission-matrix.md](permission-matrix.md), [migration-plan.md](migration-plan.md), [../decisions/open-decisions.md](../decisions/open-decisions.md) |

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
| D8 | **`must_change_password` follows the real password, not a client request.** A trigger on `auth.users` reacts when `encrypted_password` changes. On a normal change (the forced "Set your password" page or the forgot-password flow) it clears the flag, sets `password_changed_at` and writes an audit row. An Administrator's temporary-password reset first sets a short-lived marker (`pending_temp_password_by/_at`) through an RPC, so the trigger can tell it apart: it sets the flag back to `true` and audits the reset instead. | Kickoff §6.3: "a user cannot clear their own flag except by actually changing their password". No client can update `profiles`; the only way to clear the flag is a real password change in Auth. Existing sessions of a user whose temporary password is reset are locked to "Set your password" at once by D9; signing them out as well is done where Supabase Auth supports it (kickoff §7.4). **Exact Supabase Auth behaviour to be verified by policy tests in Slice B.** |
| D9 | Every RLS policy and RPC requires **`current_user_can_act()`** = profile `active` **and** `must_change_password = false`. A user who still has a temporary password can read only their own profile. | Kickoff §9: such a user "cannot call protected server actions or read protected data until it is changed". The database enforces this, not just proxy. |
| D10 | All admin writes after creation (assign role, deactivate, reactivate, update profile, start a temporary-password reset) go through **PostgreSQL functions called by RPC**. Each one checks the permission, applies the protection rules, changes the data **and** writes the audit row in one transaction. | Kickoff §5.3. supabase-js has no client-side transactions. |
| D11 | `audit_logs` is append-only. RLS has no update/delete policies, privileges are revoked, and a trigger raises on `UPDATE`/`DELETE`/`TRUNCATE` (this also blocks the service role). Rows are written only by `SECURITY DEFINER` functions. | Kickoff §5.3, §9. A future approved retention purge (OD-8) would need its own reviewed migration. |
| D12 | `audit_logs.action` is free text with a format check (`<domain>.<event>`), with no FK to an event-type table. | Kickoff §4.3, §5.1: later-module events are added without a schema change. A later feature (for example a workflow) can react to user status and role changes by reading these events or the tables' own triggers. Nothing in the base system blocks that. |
| D13 | Status values are `text` + `CHECK` constraints, not PostgreSQL `ENUM`s. | Easy to change later. |
| D14 | No IP address or user-agent columns in `audit_logs`. | Personal data under RA 10173. **Open decision OD-14.** |
| D15 | Temporary passwords are generated on the server with a cryptographic random generator by default, or entered by the Administrator (kickoff §7.4). Either way they must follow the password rules, are shown once, and are never stored, logged, audited or emailed. The new password must differ from the temporary one; Supabase Auth refuses a password change to the same password, and Slice B tests confirm this. | Kickoff §7.1, §7.4, §9. |
| D16 | **An unchanged temporary password expires.** `temp_password_set_at` is set when a temporary password is issued (account creation or an Administrator reset) and cleared when the user sets their own password. `CHECK (must_change_password = (temp_password_set_at IS NOT NULL))` keeps the two in step. The lifetime comes from **one function, `temporary_password_lifetime()`**: 24 hours now; later it reads the Settings table, with nothing else changing. **Enforcement:** (1) a Supabase Auth **custom access token hook** refuses to issue or refresh a session when the temporary password has expired and the sign-in method is `password` or `token_refresh` (it also refuses deactivated accounts and accounts without a profile). It allows `recovery`, so Forgot password still lets the user choose their own password. (2) Proxy checks `my_account_state()`, so an open session ends at expiry. (3) The sign-in page shows "Your temporary password has expired. Please contact the Administrator." An Administrator reset sets a new start time. | OD-12 (decided 2026-12-14). The hook makes the database the authority: a client calling Supabase directly still cannot get a session with an expired temporary password. Hook behaviour ([docs](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook)) and its availability on the free plan are **verified by tests in Slice B**. If the hook is unavailable, (2) and (3) still apply, and the gap is documented. |

## 3. What is deliberately not here

- No settings, editable lists, workflows, approvals, notifications, teams, territories, brands, currencies, campaigns, leads or Vtiger tables (kickoff §4.2, §5.1). They appear only in the draft, [erd-draft-full-system.md](erd-draft-full-system.md), and are designed in detail when each module is built.
- No team, brand or territory fields on `profiles` (OD-4).
- No `last_sign_in_at` copy. It is read from `auth.users` by a narrow server-side function, if it is shown at all.
- No settings table. The two values that move to Settings later (the 8-hour idle sign-out and the 24-hour temporary-password lifetime) each live in one place for now ([open-decisions.md](../decisions/open-decisions.md) section D).
