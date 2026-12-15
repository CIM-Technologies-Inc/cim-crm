# Claude Code Project Kickoff --- Marketing Operations Management System (M1A: ERD, Base System, and Module Placeholders)

> **Purpose:** Give Claude Code what it needs to start the Marketing
> Operations Management System (CIM CRM) while the proposal is still being
> finalized. The team will prompt tasks one at a time.
>
> **What to build now (three parts):**
>
> 1. **ERD and data model** --- a draft for the whole system, marked
>    *subject to change*. Only the base-system tables are created now.
> 2. **Base system** --- sign-in, users, roles, permissions, the User
>    Management screen, and the change history. This is the only part
>    that is settled.
> 3. **Module placeholders** --- the application shell, navigation, and
>    an empty "coming soon" page for each future module, with no
>    business logic and no tables, so each module can be built later.
>
> **Technology decisions:** Claude Code (development assistant),
> Next.js, TypeScript, React, Tailwind CSS, Vercel, and Supabase.

------------------------------------------------------------------------

## 1. Instructions to Claude Code

You are assisting the development team in starting the **Marketing
Operations Management System (CIM CRM)**. The proposal is **not final**: modules, fields, rules, milestones, and dates may
still change. This kickoff is therefore written to stand on its own.
Build only what it describes, and build it so that later decisions can
be absorbed through data, configuration, and new migrations, not
rewrites.

Before changing files:

1.  Inspect the existing repository, package manager, framework version,
    folder structure, environment files, and current implementation.
2.  If this is an existing project, preserve working conventions and
    avoid replacing or restructuring files without a clear reason.
3.  If the repository is empty, propose a clean, maintainable Next.js +
    TypeScript project structure and initialize it.
4.  Summarize the existing state and propose a short implementation plan
    before making substantial changes.
5.  Identify missing decisions explicitly. Do not invent business rules,
    access rights, retention periods, or provider configuration.
6.  Build only the three parts above. Do **not** build business logic,
    database tables, forms, calculations, or sample data for any future
    module, even where the reference documents describe it in detail.
7.  After each implementation slice, run relevant tests, linting, type
    checks, and build checks. Fix failures before proceeding.
8.  Keep documentation current, especially the ERD, data dictionary,
    permission matrix, module list, environment setup, and migration
    instructions.

**Important:** Claude Code is a development tool, not a production
service. It must not be part of the deployed runtime architecture. Do
not paste production secrets, real customer records, or personal data
into prompts or generated documentation.

------------------------------------------------------------------------

## 2. Product Context

CIM CRM will be the central platform for the Marketing department: planning,
campaigns, online forms, inquiries and leads, follow-up, handoff of
qualified leads to Sales, marketing expenses, and performance dashboards
and reports.

### 2.1 System boundary

-   **CIM CRM owns marketing operations.**
-   **Vtiger Cloud CRM remains the Sales system of record.** CIM CRM will
    later hand qualified leads to Vtiger and read sales outcomes back.
-   Do not build any Vtiger integration now. Vtiger appears only in the
    draft ERD (Section 5.2) and as a placeholder page.

### 2.2 What is settled and what is not

| Area | Status now | What to do |
|---|---|---|
| Sign-in, users, roles, permissions, change history | **Settled** | Build and test fully (Sections 6--7). |
| Six default roles (Section 2.3) | Settled as a starting list; permissions per role are not | Seed as data; give only the Administrator real permissions now. |
| List of future modules | Likely, may change | Keep in one configuration file (Section 8.2). |
| Data model for future modules | Draft | Document in the draft ERD only. No migrations. |
| Business rules, fields, statuses, KPIs, approvals, workflows | Not settled | Do not build. Record questions as open decisions. |

### 2.3 Default roles

1.  **Administrator** --- manages users, roles, system settings, and the
    change history.
2.  **Marketing Manager**
3.  **Marketing Staff**
4.  **Sales Manager**
5.  **Sales Representative**
6.  **Management**

**Rules that follow from this:**

-   Store roles and permissions as **data** (seeded rows), never as
    hard-coded role names in application logic.
-   Only **user-management and access permissions** exist now (Section
    6.1). Permissions for each future module are added with that module.
-   Seed full permissions for the Administrator only. The other five
    roles are created and can be assigned, but receive no administrative
    permissions unless the team approves it. Mark any proposed
    permission as unconfirmed.
-   Adding, renaming, or retiring a role later must be possible through
    a migration or seed change, without code rewrites.

------------------------------------------------------------------------

## 3. Technology and Architecture Constraints

Use the following selected stack unless the repository already has an
approved equivalent implementation:

| Layer | Technology | Intended responsibility |
|---|---|---|
| Application | Next.js + React + TypeScript | Web application and server-side logic |
| Styling | Tailwind CSS | Responsive UI styling |
| Hosting/deployment | Vercel | Preview and production deployments |
| Database | Supabase PostgreSQL | Primary relational database |
| Authentication | Supabase Auth | Sign-in and sessions for accounts the Administrator creates |
| Authorization | PostgreSQL Row Level Security (RLS) + server-side permission checks | Enforce data and action access |

### 3.1 Architecture pattern

Use a **modular monolith**:

-   One Next.js application and one primary PostgreSQL database.
-   Organize code by business capability with clear module boundaries.
-   Do not introduce microservices, Redis, or a separate database.
-   Keep privileged operations on the server.
-   Never expose Supabase service-role/secret keys or third-party
    credentials in browser code.

Suggested structure (adjust to the repository):

``` text
src/
  app/
    (auth)/            login, forgot password, set password
    (app)/             signed-in shell
      home/            placeholder dashboard
      admin/           users, roles, change history (built)
      [module pages]/  one placeholder page per future module
  components/
  config/
    modules.ts         the module registry (Section 8.2)
  features/
    auth/
    users/
    roles/
    permissions/
    audit/
  lib/
    supabase/
    auth/
    authorization/
    validation/
  types/
supabase/
  migrations/
  seed/
docs/
  architecture/
  database/
  security/
  decisions/
  reference/
```

Do not create `features/` folders for future modules. A placeholder
module has a route and a registry entry only.

### 3.2 Environments

-   Set up separate **development/test** and **production/live**
    environments, preferably as separate Supabase projects.
-   Use separate Vercel environment variables and deployment
    environments.
-   Use **test data only** until the Data Protection Officer approves the
    data location. Staff names and email addresses are personal data too.
-   Commit `.env.example` with variable names and descriptions only.
-   Document database migration and deployment order.

------------------------------------------------------------------------

## 4. Scope

### 4.1 Build now

1.  Draft the **whole-system ERD and data dictionary** (Section 5),
    marked subject to change, and finalize the base-system part.
2.  Set up test and live environments and deployments.
3.  Build the base-system database with record-level access control,
    and document the backup approach.
4.  Build sign-in for administrator-created accounts (temporary
    password, forced password change at first login) with 8-hour idle
    sign-out, a login page, and a forgot-password / password reset flow.
5.  Set up the six roles and the base-system permissions (as data).
6.  Build the User Management screen.
7.  Build the Change History (audit log) for user and access events,
    designed so later modules can add their own events.
8.  Build the application shell, navigation, and placeholder pages for
    the future modules from a single module registry (Section 8).
9.  Set up automated tests and security checks.
10. Complete testing and fixes, and prepare a demonstration.

### 4.2 Do not build now

-   Any table, form, list, calculation, status, rule, or sample record
    for a future module (campaigns, forms, inquiries, leads, follow-up,
    expenses, workflows, approvals, dashboards, reports, Vtiger, and so
    on).
-   The business rules and settings screen and the editable lists. They
    appear as placeholders under Administration.
-   Any email sent by the application. Only Supabase Auth sends the
    password reset email.
-   Fake numbers or charts on the placeholder pages.

The 8-hour idle sign-out is kept as a single documented configuration
value. It can move into a settings screen later.

### 4.3 Leave room for later modules

Without building them, make sure the base does not block them:

-   Keep the `can()` permission helper and permission keys generic, so a
    module's keys (for example `campaigns.view`) can be added later as
    seed data.
-   Keep `audit_logs` generic, so any module can add event types.
-   Drive navigation from the module registry, so a module can be added,
    renamed, regrouped, hidden, or removed by editing one file.
-   Design user status and role changes so later features can react to
    them (for example, never notify deactivated users).

### 4.4 Priority order for implementation

**Slice A --- Foundation and design** - Inspect repository and establish
project conventions. - Create architecture notes. - Draft the
whole-system ERD and data dictionary; finalize the base-system part. -
Create the permission matrix. - Configure Supabase clients safely for
browser and server usage. - Establish migrations and seed-data
conventions.

**Slice B --- Database and security** - Implement the base-system schema
and constraints. - Add RLS policies. - Add server-side authorization
helpers. - Add test fixtures and automated policy tests.

**Slice C --- Authentication and user management** - Accounts created
by the Administrator only (no public sign-up, no invitations). - Login
page and sign-in/sign-out. - Forced password change at first login. -
Forgot password / password reset. - Session timeout policy targeting 8
hours of inactivity. - User list, create user, reset temporary password,
role assignment, activation/deactivation, and user detail/edit
workflows. - Change history for these actions.

**Slice D --- Shell and placeholders** - Application shell and
navigation from the module registry. - Placeholder page for each future
module. - Placeholder Home dashboard.

**Slice E --- Verification** - Unit, integration, authorization, RLS,
and UI tests. - Responsive and accessibility checks. - Build, lint, and
type checks. - Demonstration checklist.

------------------------------------------------------------------------

## 5. Data Model and ERD

Design the schema in Supabase PostgreSQL. Use migrations as the source
of truth. Do not rely on manual dashboard-only schema changes.

There are two levels of detail:

| Part | Detail | Migrations now? |
|---|---|---|
| Base system (Section 5.1) | Full: columns, types, keys, constraints, RLS | **Yes** |
| Future modules (Section 5.2) | Draft: main entities, key fields, relationships | **No** |

### 5.1 Base-system tables (build now)

Supabase Auth owns authentication identities. Do **not** create a second
password table or store password hashes in application tables. Use
`auth.users` as the identity source and link an application profile
table to it.

| Table | Purpose | Notes |
|---|---|---|
| `profiles` | Application user profile | `id` references `auth.users.id`; display name, status, `must_change_password` (boolean, default true), created by, password changed at, timestamps. Keep other fields to a minimum until approved. |
| `roles` | System roles | Stable role key, display name, description, active flag |
| `permissions` | Atomic permissions | Stable permission key, module/resource, action, description |
| `role_permissions` | Role/permission mapping | Unique role + permission pair |
| `user_roles` | User-to-role assignment | Enforce one active role per user until the team decides otherwise; keep the table so multiple roles can be allowed later |
| `audit_logs` | Append-only change history | Actor, action, resource type/id, timestamp, request/correlation ID, safe before/after metadata. Generic so later modules can add event types. |

Do **not** create tables for any other entity now. If a profile field
such as team, brand, or territory is likely to be needed later, list it
as an open decision rather than adding it.

### 5.2 Draft ERD for the whole system (document only)

Draft the future entities so the base-system design fits them, and so
the team has a starting point to review. Mark the whole section
**DRAFT --- subject to change**. Show main entities, their key fields,
and relationships only; do not fix column types or constraints yet.

Use these candidate entity groups as a starting point. They come from
the current draft proposal and may be renamed, merged, or dropped:

| Group | Candidate entities |
|---|---|
| Settings and lists | settings and setting history; reference lists (brands, channels, industries, reasons, campaign types, currencies) |
| Planning | marketing plans, objectives, targets (per period, person, brand, segment) |
| Campaigns | campaigns, campaign owners, budgets, expenses, expense categories, campaign targets, channel results, tracking links |
| Online forms | forms, form versions, form submissions, consents, privacy notice versions |
| Customers | accounts (companies), contacts |
| Inquiries and leads | inquiries, leads, lead status history, lead owners and collaborators, scores and score factors |
| Follow-up | activities (call, email, meeting), tasks |
| Sales handoff | handoffs, Vtiger record references, sync log, retry queue |
| Attribution | campaign touches |
| Workflows and approvals | workflows, workflow runs, approval rules, approval requests, approval decisions, notifications |
| Reporting | saved filters, saved reports, report schedules |
| Privacy | privacy requests, retention reviews |

Guidance for the draft:

-   Keep account, contact, inquiry, lead, and opportunity as separate
    records; one company can have many contacts, inquiries, and leads.
    Opportunities stay in Vtiger; CIM CRM keeps only a reference and the
    outcome fields it reads back.
-   Link every future entity that has an owner or creator to `profiles`,
    and every audited change to `audit_logs`, to confirm the base design
    fits.
-   Record each open question about the draft in the open decisions file
    rather than choosing a business rule.

### 5.3 Important database design rules

-   Use UUID primary keys for application-owned entities.
-   Use `timestamptz` for timestamps and store in UTC.
-   Include `created_at`, `updated_at`, and actor references where
    appropriate.
-   Add unique constraints for stable keys such as role key and
    permission key.
-   Use foreign keys and appropriate delete/update behavior.
-   Prefer deactivation over hard deletion for users and roles.
-   Keep audit history immutable to ordinary application users.
-   Do not store secrets or authentication tokens in audit records.
-   Use database constraints for invariants where practical.
-   Use explicit transaction boundaries for multi-step admin changes
    such as role assignment.

### 5.4 ERD deliverables

Create these files under `docs/database/`:

-   `erd.md` --- Mermaid ER diagram of the base-system tables (final).
-   `erd-draft-full-system.md` --- Mermaid ER diagram of the whole
    system, with the base-system tables and the draft future entities
    shown separately and the heading "DRAFT --- subject to change".
-   `data-dictionary.md` --- base-system table/column descriptions,
    types, nullability, defaults, constraints; a short draft section
    for future entities (purpose and key fields only).
-   `permission-matrix.md` --- role-to-permission matrix for the
    base-system permissions; mark unconfirmed items.
-   `migration-plan.md` --- migration ordering, seed strategy,
    rollback/forward-fix approach, and how future modules add their own
    migrations.

Present the ERDs and data dictionary for review before implementing the
schema.

------------------------------------------------------------------------

## 6. Roles, Permissions, and Authorization

### 6.1 Authorization model

Implement **RBAC** (role-based access control) with:

-   Roles assigned to authenticated users.
-   Permissions as stable keys. Base-system keys: `users.view`,
    `users.create`, `users.update`, `users.deactivate`, `roles.view`,
    `roles.assign`, `audit_logs.view`.
-   A central server-side authorization helper used by server
    actions/route handlers, for example `can("users.create")`.
-   RLS policies that protect rows, including profile visibility and
    administration data.
-   UI elements that reflect permissions for usability, while
    recognizing that hiding a button is not authorization.

Never check role names in application code. Check permissions only, so
that the role-to-permission matrix can change without code changes.

### 6.2 Protection rules

-   Users cannot grant themselves permissions or elevate their own role.
-   The last active Administrator cannot be removed or deactivated.
-   System roles and their permissions are read-only for now. Only
    authorized role assignment is allowed. Editing role permissions
    through the screen is decided later (open decision).

### 6.3 RLS expectations

-   Enable RLS on every exposed application table.
-   Deny access by default; add narrowly scoped policies.
-   Test policies using different user identities and roles.
-   Ensure a user cannot read or modify another user's private profile
    fields unless explicitly allowed.
-   Ensure only authorized administrators can create users, reset
    temporary passwords, assign roles, or view audit records.
-   Ensure a user cannot clear their own `must_change_password` flag
    except by actually changing their password through the server-side
    flow.
-   Keep privileged service-role access on trusted server-side code only.
-   Document any tables accessed only through server-side privileged
    functions.

------------------------------------------------------------------------

## 7. Authentication and User Management

### 7.1 Authentication requirements

-   Administrator-created accounts only. Public self-registration must
    be disabled. There are no invitation emails or invitation links.
-   No multi-factor authentication for now.
-   The Administrator creates each user (email, display name, role, and
    a temporary password) through a server-side action that uses the
    Supabase Auth admin API (service-role key on the server only). The
    account is created with the email marked as confirmed, and the
    profile's `must_change_password` flag set to true.
-   Generate a strong temporary password by default, show it to the
    Administrator once, and never store it, log it, or email it from the
    system. How the Administrator hands it to the user is an open
    decision.
-   **Forced password change:** while `must_change_password` is true,
    the signed-in user can only reach the "Set your password" page and
    sign out. Enforce this on the server (middleware and server
    actions), not only in the UI. The new password must follow the
    Supabase Auth password rules and differ from the temporary one.
    After a successful change, clear the flag, record
    `password_changed_at`, sign out other sessions where Supabase Auth
    supports it, and send the user to Home.
-   Configure the idle session policy to **8 hours**. Verify the actual
    enforcement behavior; do not assume a front-end timer alone is
    sufficient.
-   Provide sign-out and session-expiry handling.
-   Do not implement custom password storage.

### 7.2 Login page

Build a single, simple login page as the entry point for all users.

**Fields and actions** - Email address and password, with visible
labels (not placeholder-only). - Show/hide password toggle. - "Sign in"
button. - "Forgot password?" link. - No "Sign up" or "Create account"
link; accounts are created by the Administrator only.

**Behavior** - Validate required fields and email format before
submitting. - Disable the button and show progress while signing in. -
After sign-in, send the user to the page they originally requested if
they are allowed to see it; otherwise to Home. - A signed-in user who
opens the login page is sent to Home.

**States and messages** (plain language, no technical error codes):

-   **Wrong email or password:** one generic message, for example
    "Email or password is incorrect." Never say which one was wrong or
    whether the email exists.
-   **Too many attempts:** if Supabase Auth rate-limits the attempts,
    show "Too many attempts. Please wait a few minutes and try again."
    Do not build a custom lockout unless the team approves one (open
    decision).
-   **Deactivated account:** the user cannot sign in. Show a generic
    message asking them to contact the Administrator; do not reveal
    account details.
-   **Session expired:** after the 8-hour idle sign-out, return to the
    login page with "Your session has ended. Please sign in again."
-   **First sign-in with a temporary password:** after sign-in, go
    straight to "Set your password" with "Please set your own password
    to continue." The user cannot open other pages until it is done.
-   **Service unavailable:** a general "Something went wrong. Please
    try again." message, with details logged on the server only.

**Accessibility and layout** - Works on mobile, tablet, and desktop. -
Fully usable by keyboard; Enter submits the form. - Visible focus
states and sufficient contrast (WCAG 2.2 AA). - Error messages are
announced to screen readers and linked to the relevant field. - Support
password managers (correct autocomplete attributes). - Do not
communicate errors using color alone.

### 7.3 Forgot password / password reset

Use Supabase Auth's supported password reset (recovery) flow. Do not
build custom reset tokens or password storage.

-   **Request:** the user enters their email on a "Forgot password"
    page. Always show the same message, for example "If this email
    belongs to an account, a reset link has been sent." Never reveal
    whether the email exists (no account enumeration).
-   **Active users only:** only active accounts created by the
    Administrator can reset a password. Requests for unknown or
    deactivated accounts send no email but show the same message. A
    completed reset also clears `must_change_password`, because the user
    has chosen their own password.
-   **Reset link:** opens a "Set new password" page. Expired or used
    links show a clear message and a way to request a new link.
-   **New password:** enter and confirm the new password, following the
    password rules configured in Supabase Auth. Show the rules before
    the user types.
-   **After reset:** sign the user out of other sessions where Supabase
    Auth supports it, then send them to the login page with a success
    message.
-   **Change history:** record password reset requested and completed
    as security events (actor, timestamp), never the password or link.
-   **Email content:** use a plain, organization-branded email template
    configured in Supabase Auth, in the test environment first.

The password reset email template, sender address, and link expiry time
follow Supabase Auth configuration and must be documented. Do not
assume default values are approved.

### 7.4 User Management screen

**User list** - Search by name/email. - Filter by role and account
status. - Sort and paginate. - Display name, email, role, status,
"Password not yet changed" indicator (from `must_change_password`),
last sign-in if safely available, and created date.

**Create user** - Enter email and display name. - Assign a role. -
Generate (or enter) a temporary password that follows the password
rules; show it once with a copy button. - Reject an email that already
belongs to an account. - Record who created the user and when.

**Reset temporary password** - For a user who forgot their password or
never signed in, the Administrator can set a new temporary password.
This sets `must_change_password` back to true and signs the user out of
existing sessions where Supabase Auth supports it.

**User detail/edit** - View profile and assigned role. - Change role
only if the current actor has permission. - Deactivate/reactivate
without deleting historical records. - Show change history for that
user. - Prevent self-escalation and last-administrator lockout.

**UX states** - Loading, empty, error, success, validation, password
not yet changed. - Confirm high-impact actions. - Explain why an action
is unavailable.

### 7.5 User status model

-   `active`
-   `deactivated`

Whether the user still has to change the temporary password is tracked
by the `must_change_password` flag, not by a separate status.

### 7.6 Change history

Record at minimum: user created, temporary password reset by the
Administrator, first password change completed, deactivation,
reactivation, role assignment changes, and sign-in security events
where available. Each event includes actor, action, target, timestamp,
and a safe summary of changed fields. Do not log passwords, tokens, or
unnecessary personal data.

------------------------------------------------------------------------

## 8. Application Shell and Module Placeholders

### 8.1 Visual reference

The prototype dashboard image (`docs/reference/prototype-dashboard.png`,
supplied with this kickoff) shows the intended look: a dark green header
with the CIM logo and page title, white cards with green accents, a
filter bar, a row of KPI cards, and chart panels. Use it as a **style
reference** for the shell (colors, header, cards, spacing). Do not
build its charts, numbers, filters, or alert logic now.

Put the colors in Tailwind theme tokens (for example `brand-primary`) so
they can be adjusted in one place.

### 8.2 Module registry

Keep the list of modules in **one configuration file**
(`src/config/modules.ts`). Navigation, routes, and placeholder pages
are generated from it. Each entry has:

| Field | Purpose |
|---|---|
| `key` | Stable key, for example `campaigns` |
| `label` | Display name in the navigation |
| `group` | Navigation group |
| `path` | Route, for example `/campaigns` |
| `icon` | Icon name |
| `status` | `available` or `coming_soon` |
| `permission` | Permission key needed to see it; `null` for placeholders for now |
| `description` | One plain sentence shown on the placeholder page |

Starting list (from the current draft proposal; it may change, so edit
the registry rather than the code):

| Group | Module | Status |
|---|---|---|
| --- | Home (dashboard) | Placeholder |
| Plan & Execute | Marketing Planning | Coming soon |
| Plan & Execute | Campaigns | Coming soon |
| Plan & Execute | Channels & Tracking | Coming soon |
| Plan & Execute | Online Forms (Form Studio) | Coming soon |
| Plan & Execute | Inquiries | Coming soon |
| Plan & Execute | Accounts & Contacts | Coming soon |
| Manage & Convert | Leads | Coming soon |
| Manage & Convert | Follow-ups | Coming soon |
| Manage & Convert | Sales Handoff (Vtiger) | Coming soon |
| Measure & Control | Expenses | Coming soon |
| Measure & Control | Workflows | Coming soon |
| Measure & Control | Approvals | Coming soon |
| Measure & Control | Reports & Analytics | Coming soon |
| Administration | Users | **Built** |
| Administration | Roles & Permissions (view only) | **Built** |
| Administration | Change History | **Built** |
| Administration | Settings & Lists | Coming soon |

### 8.3 Placeholder pages

Each "coming soon" page shows, inside the normal shell:

-   The module name and its one-sentence description from the registry.
-   A "Coming soon" badge (text, not color alone).
-   Nothing else: no forms, tables, sample data, or buttons that look
    usable.

Placeholder pages need a signed-in, active user with a changed password,
like every other page. They read no data and call no server actions.

### 8.4 Home placeholder

Home is a placeholder for the future dashboard. Follow the layout of the
reference image with **empty, clearly labelled** areas: a header with the
page title, an empty filter bar area, a row of KPI card outlines, and
chart panel outlines, each marked "Coming soon". Show no numbers, no
fake charts, and no sample data. A short welcome line with the user's
name is fine.

### 8.5 General UI requirements

-   Consistent application shell with navigation (grouped as in the
    registry), page title, and current-user menu with sign-out.
-   Admin area distinct and permission-protected.
-   Mobile-responsive; navigation collapses on small screens; tables may
    switch to stacked cards.
-   Semantic HTML, labelled inputs, keyboard navigation, visible focus
    states, clear validation messages, sufficient contrast. Target WCAG
    2.2 AA.
-   Do not communicate status using color alone.
-   Reusable components for tables, filters, dialogs, form fields,
    badges, pagination, cards, and the placeholder page.

------------------------------------------------------------------------

## 9. Testing and Quality Requirements

**Database and RLS** - Unauthenticated users cannot access protected
data. - A non-admin user cannot access administrative tables/actions. -
A user cannot change their own role or elevate privileges. - Authorized
administrators can perform permitted operations. - Users cannot read or
update another user's restricted profile data. - Audit records cannot be
modified or deleted. - Deactivated users cannot use protected functions.

**User management** - Create-user validation and duplicate email
handling. - Only authorized administrators can create users or reset
temporary passwords. - Temporary passwords never appear in logs, audit
records, or responses after the first display. - Role assignment
authorization. - Last active administrator protection. -
Deactivation/reactivation. - Idle sign-out after 8 hours.

**Forced password change** - A user with `must_change_password` true
is redirected to "Set your password" from every page, including
placeholder pages, and cannot call protected server actions or read
protected data until it is changed. - The new password must differ from
the temporary one. - After the change, the flag is cleared and the event
is recorded. - A user cannot clear the flag directly.

**Login and password reset** - Wrong email or password shows one
generic message. - Too-many-attempts, deactivated account, expired
session, and first-sign-in (temporary password) states behave as
specified. - Deactivated users cannot sign in. - Forgot password shows
the same message for known and unknown emails. - Only active users
receive a reset email. - Expired or used reset links are rejected. -
Password reset requests and completions are recorded in the change
history without passwords or links. - The login and reset pages pass
keyboard, screen-reader label, and responsive checks.

**Shell and placeholders** - Every registry entry has a working route
and navigation item. - Adding, renaming, or removing a registry entry
changes navigation without other code changes. - Placeholder pages
require sign-in and show no data. - Admin pages are hidden from and
refused to users without permission.

**Application quality** - Type checking, linting, formatting, and
production build. - Responsive and keyboard/form-label accessibility
checks. - No secrets committed to source control.

Do not claim a test has passed unless it has actually been run.

------------------------------------------------------------------------

## 10. Security and Operational Requirements

-   HTTPS in deployed environments.
-   Secrets in secure provider environment variables; separate
    non-production and production credentials.
-   RLS enabled and tested; least privilege for credentials.
-   Document the selected Supabase plan's backup and restore
    capabilities; do not assume them.
-   Review the Supabase region and Vercel data locations with the Data
    Protection Officer **before** creating the production project and
    before loading real personal data. The region usually cannot be
    changed later without moving the database.
-   Follow the Philippine Data Privacy Act of 2012 and
    organization-approved privacy policies.
-   Do not set retention periods without DPO/business approval.

------------------------------------------------------------------------

## 11. Definition of Done

-   [ ] Repository structure and local setup documented.
-   [ ] Test and live environments documented and configured as
    approved.
-   [ ] Base-system ERD and data dictionary completed and reviewed.
-   [ ] Whole-system draft ERD completed, marked "subject to change",
    and reviewed.
-   [ ] Database migrations for the base-system tables committed and
    reproducible; no tables for future modules.
-   [ ] Six roles and base-system permissions seeded as data.
-   [ ] Administrator-created accounts implemented (no public sign-up,
    no invitations, no MFA), with forced password change at first login
    enforced on the server.
-   [ ] Eight-hour idle sign-out implemented, verified, and documented.
-   [ ] Login page built with all states (wrong credentials, too many
    attempts, deactivated, session expired, first sign-in with a
    temporary password) and accessibility checks passed.
-   [ ] Forgot password / password reset works for active users only,
    without revealing whether an email exists, and its email template
    and link expiry are documented.
-   [ ] Server-side permission checks implemented; no role-name checks
    in code.
-   [ ] RLS enabled and automated policy tests passing.
-   [ ] User Management screen supports list, search/filter, create
    user, reset temporary password, role assignment, and
    deactivation/reactivation.
-   [ ] Change History shows user and access events to authorized
    users.
-   [ ] Application shell, navigation, Home placeholder, and a
    placeholder page for every registry entry built from the module
    registry.
-   [ ] Automated tests, lint, type check, and production build pass.
-   [ ] Backup approach documented.
-   [ ] Open decisions recorded.
-   [ ] Demonstration to the team completed.

------------------------------------------------------------------------

## 12. Decisions Claude Code Must Surface --- Do Not Guess

Create `docs/decisions/open-decisions.md` and list:

1.  Can a user have exactly one role or multiple roles?
2.  Are role permissions fixed defaults or editable by an Administrator
    through the screen?
3.  Can there be multiple Administrators? Who approves Administrator
    assignment?
4.  What profile fields are required beyond email and display name (for
    example team, brand, or territory, which later lead assignment may
    need)?
5.  What are the final permissions for each of the six roles, including
    which roles see which modules?
6.  How should the eight-hour idle timeout be enforced with the chosen
    Supabase Auth/session configuration?
7.  Who can view and export change history?
8.  What retention period applies to user and audit records?
9.  Which Supabase region and Vercel locations are approved by the DPO?
10. Which Supabase and Vercel plans are selected, and what backup and
    restore capabilities do they provide?
11. Is a custom account lockout needed after repeated failed sign-ins,
    beyond Supabase Auth's built-in rate limits? What password rules
    and reset-link expiry are approved?
12. How does the Administrator hand the temporary password to a new
    user (for example in person or through a separate approved
    channel)? Should an unused temporary password expire after a set
    number of days?
13. Is the module list and grouping in Section 8.2 confirmed?
14. Questions raised while drafting the whole-system ERD (record each
    one; do not choose an answer).

When a decision blocks implementation, stop and ask the development
team. If a reversible default is safe, document it and isolate it so it
can be changed easily.

------------------------------------------------------------------------

## 13. First Task for Claude Code

1.  Inspect the repository and report the current stack and project
    state.
2.  Identify existing Supabase configuration, migrations, authentication
    code, UI components, and deployment settings.
3.  Produce an implementation plan for the three parts, with
    dependencies.
4.  Draft the base-system ERD, the whole-system draft ERD (Mermaid), and
    a first-pass data dictionary.
5.  Draft the permission matrix and mark unconfirmed items.
6.  Draft the module registry.
7.  List the open decisions.
8.  Wait for developer review of the ERDs, permission matrix, and
    module registry before applying schema changes.
9.  Once approved, implement in small, tested increments. The team
    will prompt each task; do only the task asked, within this
    kickoff's scope.

**Do not generate the entire application in one pass.** Establish the
data model and security boundaries first, then build sign-in and user
management on top of them, then the shell and placeholders.

------------------------------------------------------------------------

## 14. Reference Documents (background only)

-   `Marketing_Operations_System_Proposal_Final.docx`
-   `prototype-dashboard.png` (visual reference, Section 8.1)

The proposal is still being finalized and may change. Use it only as
background for the draft ERD and the module list. **This kickoff
defines what to build now.** If the proposal describes a feature,
field, rule, milestone, or date that this kickoff does not, do not
build it; record any question for the team instead.
