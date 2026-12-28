# Solution Architecture and Delivery Plan

| | |
|---|---|
| Status | **Draft v1 (2026-12-18), for review** (tracker M0-9). Sections 1–4 describe what is **built and running** on the test site. Section 5 (Vtiger) and section 6 (delivery plan) are **drafts**: they depend on decisions and checks that are still open, which are named where they apply |
| Sources | Kickoff (2026-12-14); Proposal (`docs/reference/Marketing_Operations_System_Proposal_Final.docx`) §11 Integration, §12 Roadmap, §13 Roles; the sprint tracker (`docs/standup/sprint-tracker.xlsx`, `standup` branch); [open-decisions.md](../decisions/open-decisions.md) |
| Related | [erd.md](../database/erd.md) (base system), [erd-draft-full-system.md](../database/erd-draft-full-system.md) (all modules, draft), [data-dictionary.md](../database/data-dictionary.md), [permission-matrix.md](../database/permission-matrix.md), [migration-plan.md](../database/migration-plan.md), [module-registry.md](module-registry.md) |

## 1. Summary

CIM CRM is a web application for the Marketing department. It has three main parts:
- a **Next.js application** hosted on **Vercel**;
- a **Supabase** project for the database and for sign-in;
- **GitHub** for the code, with automatic checks on every change.

Both Vercel's server code and the Supabase database run in **Singapore**. **Vtiger Cloud CRM** stays the Sales department's system. A later milestone (M6) connects the two, so qualified leads go to Sales and sales results come back for reporting.

Security does not depend on the screens alone. Every page and action checks permissions on the server, and the database checks them again with its own access rules. So a mistake in one layer cannot expose data.

## 2. Components and how they connect

```mermaid
flowchart LR
    U["Users<br/>(web browser)"]
    subgraph V["Vercel (functions in Singapore, sin1)"]
        P["Proxy<br/>session, idle sign-out,<br/>account checks"]
        A["Next.js app<br/>pages and server actions"]
    end
    subgraph S["Supabase (Singapore, ap-southeast-1)"]
        AU["Auth<br/>sign-in, sessions,<br/>reset email"]
        DB[("PostgreSQL<br/>tables, access rules (RLS),<br/>database functions")]
    end
    G["GitHub<br/>code, migrations"]
    CI["GitHub Actions<br/>checks, tests, build"]
    VT["Vtiger Cloud CRM<br/>(Sales; connected in M6)"]

    U -- "HTTPS" --> P --> A
    A -- "as the signed-in user" --> DB
    A -- "server only: create user,<br/>temporary password, ban" --> AU
    AU -- "access token hook" --> DB
    AU -. "password reset email" .-> U
    G -- "every push" --> CI
    G -- "every push to main" --> V
    G -. "migrations, applied with<br/>the Supabase CLI after approval" .-> DB
    A -. "M6, draft: handoff and<br/>read-back (section 5)" .-> VT
```

| Component | What it does | Where |
|---|---|---|
| Browser | Shows the pages. Holds only the session cookies and the **publishable** key, which gives no access beyond what the database's access rules allow | User's device |
| Proxy (`src/proxy.ts`) | Runs before every page request. Refreshes the session, signs out after the **Idle sign-out** setting (8 hours), ends sessions of deactivated users, expired temporary passwords and sessions replaced by an Administrator reset, and sends users with a temporary password to "Set your password". Only quick checks: never the only control | Vercel, Singapore |
| Next.js application | Pages are built on the server. Each admin page checks its permission (`can()`), and each action re-checks it (`requirePermission()`) before calling the database | Vercel, Singapore |
| Supabase Auth | Sign-in with email and password, sessions, password reset email. A **custom access token hook** asks the database before issuing or refreshing a session (no profile, deactivated, or expired temporary password: refused) | Supabase, Singapore |
| PostgreSQL | The data. **Row Level Security** on every table; all changes go through database functions that check the permission, apply the rules and write the change history in one transaction | Supabase, Singapore |
| GitHub | Source code, migrations, tests and documents. Private repository `CIM-Technologies-Inc/cim-crm` | GitHub |
| GitHub Actions | On every push: lint, type check, formatting, 514 database tests, production build. Uses no secrets | GitHub |
| Vtiger Cloud CRM | Sales' system of record for opportunities and outcomes. **Not connected yet** (section 5) | Vtiger Cloud |

## 3. Each part

### 3.1 Application

- **Framework:** Next.js 16 (App Router, Cache Components), React, TypeScript, Tailwind CSS. Package manager: pnpm.
- **Pages** load their data on the server inside loading boundaries, so the page frame appears at once and the data streams in.
- **Server actions** make every change. Each one checks the permission, then calls one database function.
- **Navigation** comes from one file, the module registry (`src/config/modules.ts`). Future modules appear as "coming soon" pages until they are built.
- **Secret key:** the Supabase secret key is used only by server code (`src/lib/supabase/admin.ts`), and only for the Auth Admin API (create a user, set a temporary password, deactivate). It never reaches the browser and is never used to read or write tables (migration 7 removes its table access).

### 3.2 Database and sign-in

- **Schema changes** only through migration files in `supabase/migrations/` (32 so far), applied with the Supabase CLI after approval. Applied migrations are never edited; mistakes are fixed by a new migration ([migration-plan.md](../database/migration-plan.md)).
- **Tables:**
  - base system: `profiles`, `roles`, `permissions`, `role_permissions`, `user_roles`, `audit_logs`;
  - Settings & Lists: `settings`, `setting_versions`, `lists`, `list_items` ([erd.md](../database/erd.md)).
- **Access rules (RLS)** on every table. Signed-out visitors can read nothing. No client role can insert, update or delete any table directly; changes go through database functions.
- **Change history** (`audit_logs`) is append-only: rows cannot be changed or deleted, not even with the secret key.
- **Accounts** are created only by an Administrator. The database itself refuses any account created another way (for example if public sign-up were switched on by mistake).
- **Settings** that the system reads (idle sign-out, temporary password expiry) are database rows an Administrator can change on screen, with history and restore.

### 3.3 Hosting and environments

| | Test | Live |
|---|---|---|
| Purpose | Development and testing with **made-up data only** | Real use |
| Supabase | Project in Southeast Asia (Singapore), free plan | **Not created yet.** Supabase Pro planned (OD-10) |
| Vercel | Deploys every push to `main` to the test site; functions in Singapore (`vercel.json`, since 2026-12-17) | Vercel Pro planned (OD-10) |
| Data | Test data only | Waits for the DPO's approval of the data location (OD-9) |

- Two environments only, test and live (OD-22).
- Settings for each environment (Supabase URL and keys) are kept in Vercel's project settings, and in `.env.local` on a developer's computer. They are never in git.
- **Cost:** the team stated US$25/month for Supabase Pro and US$20/month for Vercel Pro for live (OD-10). The proposal estimated US$45–80/month and said to re-check it before purchase.

### 3.4 Delivery pipeline

1. A change is made and checked locally (`pnpm check`, `pnpm test`, `pnpm build`).
2. A database change is tried with a dry run, then applied to the test database, each time with approval.
3. The change is pushed to `main` on GitHub:
   - **GitHub Actions** runs the checks, the database tests and a build, and shows ✔ or ✖ on the commit;
   - **Vercel** builds and deploys the test site.
4. The change is tested on the test site.

A failed check does not stop Vercel from deploying today; it is a warning, not a gate. Making Vercel wait for the checks is possible later.

### 3.5 Email

- The application sends **no email itself** (kickoff §4.2). Supabase Auth sends the password reset email.
- **Waiting on custom SMTP:** Supabase's built-in email sends only 2 emails per hour and its templates can't be changed, so Forgot password is paused until a mail service is connected to Supabase Auth. The code fix is ready.
- **Scheduled report emails** (M8) will need an email service as well (proposal §12.1 dependencies).

### 3.6 Backups

- **Schema:** can always be rebuilt from the migrations in the repository.
- **Data:** a scheduled export with a restore test is planned ([open-decisions.md](../decisions/open-decisions.md) OD-10 note B). It **waits for the team to decide how often to back up and how long to keep backups (OD-46)**. The retention period needs business and DPO approval (OD-8).
- **Live (Supabase Pro):** Pro's automatic backups will be used and documented when live is created.

## 4. Security model

| Layer | What it enforces |
|---|---|
| Supabase Auth and the token hook | Only Administrator-created accounts can sign in. A deactivated account, or a temporary password older than the **Temporary password expiry** setting (24 hours), gets no session. A session from before an Administrator reset is not refreshed |
| Proxy | Idle sign-out; ends sessions that are deactivated, expired, replaced or deleted; keeps users with a temporary password on "Set your password" |
| Pages and actions | `can()` / `requirePermission()` with permission keys, never role names |
| Database | Row Level Security on every table; functions re-check the permission and the rules (not your own role, keep at least one active Administrator, allowed setting ranges, unique list names); no direct writes for any client role |
| Change history | Every user, access, setting and list change is recorded with who and when; append-only |

- **Never stored, logged or emailed:** passwords (temporary or own), tokens, reset links, IP addresses (OD-14).
- **Personal data:** handled under the Data Privacy Act of 2012 (RA 10173). Until the DPO approves the data location, test data only (OD-9).
- **Secrets:** only in Vercel's project settings and developers' `.env.local`; never in browser code, git or chat.
- **Development tools are not part of the system:** AI development tools (Claude Code), Docker and the like are used on developer computers only and are never part of what runs for users.
- **Automated tests** check the access rules for each kind of user on every push (section 3.4).

## 5. Vtiger integration (DRAFT)

> **DRAFT: subject to change.** Nothing is built for Vtiger yet; it is milestone M6. This section collects what the proposal (§11) and the draft ERD (§2.8) say. The final design depends on CIM's Vtiger setup, which has **not been checked yet (tracker M0-5)**.

### 5.1 Who owns what (proposal §11.1)

| Data | Owner |
|---|---|
| Campaigns, budgets and expenses, inquiry capture, original lead source, qualification and score, marketing activities, nurturing, follow-up tasks, marketing owner, handoff readiness | **CIM CRM** |
| Sales lead review and ownership, acceptance or rejection, sales activities, opportunities and stages, quotations, negotiation, sales value, close date, won/lost, loss reason | **Vtiger** |
| Account and contact details Sales needs, product interest, requirement summary, campaign and source references, qualification notes, handoff time, Vtiger record IDs, selected sales status and outcome fields | **Shared**: sent or read back |

Opportunities stay in Vtiger (kickoff §5.2). CIM CRM keeps only a reference and the outcome fields it reads back.

### 5.2 Flow (proposal §11.2)

```mermaid
sequenceDiagram
    participant M as Marketing (CIM CRM)
    participant C as CIM CRM server
    participant V as Vtiger
    participant S as Sales (Vtiger)
    M->>C: Lead meets the handoff criteria, Marketing submits it
    C->>V: Look for an existing account, contact or lead (matching rules)
    C->>V: Create or update the record with the handoff details
    V-->>C: Vtiger record ID (stored in CIM CRM)
    S->>V: Accept or reject, assign owner, work the opportunity
    V-->>C: Status and outcome read back (accepted, stage, won/lost, value, close date, reason)
    C->>M: Funnel, attribution and ROI reports linked to the original lead and campaign
```

### 5.3 How it fits the design

- **Vtiger IDs** are kept in one place (`external_record_links`), never as columns on CIM CRM tables (draft ERD S5).
- **Every attempt** is logged in `sync_log`. Failed attempts go to `sync_retry_queue`, so they can be retried without creating duplicates and are visible to an Administrator (proposal §11.3; draft ERD §2.8).
- **Outcomes** read back are stored in `opportunity_outcomes`.
- **Before the integration exists:** handoffs and outcomes can be recorded by hand, so reports work early (proposal §11; who records them is OD-31).
- **Credentials:** a Vtiger integration user, kept like the other secrets, server-side only, least privilege (proposal §11.3).
- **Direction:** CIM CRM → Vtiger for handoff data, Vtiger → CIM CRM for sales status and outcomes. No two-way editing of the same fields.

### 5.4 Open before M6 can be designed

| Item | Where tracked |
|---|---|
| Read-only check of CIM's Vtiger setup: modules, fields, API access, authentication, rate limits, webhooks | Tracker M0-5 (not done yet) |
| A Vtiger integration user | Proposal §12.1 dependencies |
| Field mapping, allowed values, status mapping, which system may update each field | Proposal §11.3 |
| Duplicate matching rules for accounts, contacts and leads | Proposal §11.3 |
| Handoff criteria: MQL, SAL (if adopted) and SQL definitions | Proposal DP-18; tracker M5-4 |
| Sync timing: near real-time or scheduled (for example every 15 minutes) | OD-38, proposal DP-27 |
| Manual recording before the integration: who records, which outcome fields | OD-31, proposal DP-19 |
| Who monitors integration health and fixes failed transfers | Proposal §11.3 |

Other integrations the proposal says to **assess** (website forms, email marketing, advertising, analytics, finance data) are not in committed scope (proposal §11).

## 6. Delivery plan (DRAFT)

### 6.1 Milestones

Work is delivered one milestone at a time; each ends with a review and sign-off (proposal §12.1). The sprints and dates below are from the **sprint tracker**, which is the current working plan. Sprints are two weeks; sprints 9–12 (Apr 12 to Jun 4, 2027) have no tasks yet.

| Milestone | Delivers | Planned sprints | Dates | Status 2026-12-18 |
|---|---|---|---|---|
| **M0** Planning and prototype | Process workshops, KPI definitions, Vtiger read-only check, ERD, data dictionary, business process document, architecture and delivery plan, prototype walkthrough | 1–2 | Dec 14, 2026 – Jan 8, 2027 | In progress: ERD in review; architecture drafted (this document); workshops and Vtiger check not started |
| **M1** Foundation | Environments, database with backups and access control, roles and permissions, user management, settings and lists, change history, testing | 3 | Jan 11–22, 2027 | **Started early**: most of it is built on the test site; see 6.4 |
| **M2** Campaigns and channels | Campaigns, approval by the Marketing Director (OD-48), budgets and expenses (90% alert), targets and channel results, planning, calendar and templates, channel lists and UTM link builder | 4 | Jan 25 – Feb 5 | Not started |
| **M3** Form Studio | Form builder, multi-step and conditional forms, consent and privacy notice, branding and versions, publishing, spam protection, UTM capture, submission storage and email service | 5 | Feb 8–19 | Not started |
| **M4** Leads | Inquiries with response deadlines, assignment, accounts and contacts, leads with history, duplicates and merge, stages, activities and tasks, **CSV import and export**, form performance, manual handoff to Sales, privacy tools, importing existing leads | 6 | Feb 22 – Mar 5 | Not started |
| **M5** Scoring and attribution | Configurable lead scoring with reasons, priority bands, MQL/SAL/SQL rules, website tracking, first- and last-touch attribution | 7 | Mar 8–19 | Not started |
| **M6** Vtiger integration and follow-up alerts | Vtiger connection and field mapping, automatic handoff, read-back of sales results, retry queue and monitoring, Untouched and Cold alerts, reminders, SLA status | 7 | Mar 8–19 | Not started |
| **M7** Dashboards | Management, Marketing Manager and staff dashboards, KPIs, filters, drill-down, saved layouts | 8 | Mar 22–31 | Not started |
| **M8** Reports | Report engine, standard and custom reports, PDF/Excel/CSV export, scheduled email delivery, final ERD and documentation | 8 | Mar 22–31 | Not started |
| **M9** Go live | User acceptance testing with pilot users, training, pilot go-live | 8 | Mar 22–31 | Not started |

**Differences to resolve in review:**
- **Dates:** the proposal's indicative dates (§12.1) are later than the tracker's: M8 done by 18 Jun 2027 with two developers, or 7 Sep 2027 with one. The number of developers is proposal DP-23.
- **What M9 means:** in the proposal, M9 is "later capabilities after go-live", and the pilot launches with M4. In the tracker, M9 is the go-live itself.
- **Workflows and Approvals:** the proposal puts the workflow builder in M1 and approval rules in M2. They are not tasks in the tracker yet.
- **Two milestones in one sprint:** M5 and M6 share sprint 7, and M7, M8 and M9 share sprint 8.

### 6.2 Dependencies

```mermaid
flowchart LR
    M0["M0 Planning"] --> M1["M1 Foundation"]
    M1 --> M2["M2 Campaigns"]
    M2 --> M3["M3 Form Studio"]
    M2 --> M4["M4 Leads"]
    M3 --> M4
    M4 --> M5["M5 Scoring"]
    M4 --> M6["M6 Vtiger"]
    M5 --> M6
    M2 & M4 & M6 --> M7["M7 Dashboards"]
    M7 --> M8["M8 Reports"]
    M8 --> M9["M9 Go live"]
```

- **Between milestones** (from the draft ERD, §2.0):
  - Every module uses M1's users, permissions, change history and lists.
  - Forms collect inquiries for campaigns.
  - Leads come from forms and campaigns.
  - The Vtiger handoff needs leads and the MQL/SQL rules.
  - Dashboards and reports read everything before them.
- **From outside the team:**

| Needed for | Dependency | Status |
|---|---|---|
| Live environment, any real data (M4 pilot onwards) | DPO approval of the data location (OD-9) | Pending |
| Forgot password; form and report emails (M3, M8) | A mail service (custom SMTP) | Not set up |
| Backups (M1-3) | Backup schedule and retention (OD-46, OD-8) | Open |
| Online forms (M3) | Privacy notice (proposal §12.1) | Not started |
| Campaigns, leads (M2, M4) | Process workshops with Marketing, and Marketing with Sales (M0-1, M0-2); expense categories with Finance (M0-3) | Not started |
| Lists (M1-8 onwards) | The real brands, channels, industries, reasons, campaign types and currencies (proposal DP-22 for the brand list) | Lists are empty |
| Vtiger (M6) | Section 5.4 | Open |
| Dashboards (M7) | Confirmed KPI definitions (M0-4) | KPI reference drafted |
| Role access beyond Administrator | Permissions for the other five roles (OD-5, proposal DP-15) | Open |

### 6.3 Risks

| Risk | Effect | How it is handled |
|---|---|---|
| Decisions, access or approvals arrive late | Milestones move (proposal §12.1) | Decisions are tracked in [open-decisions.md](../decisions/open-decisions.md); defaults are built so they can change later as data (OD-45) |
| Vtiger works differently than expected | The integration design changes (proposal §12.3) | Check Vtiger early (M0-5); manual recording remains as a fallback |
| Sales activity not recorded consistently | Alerts and response-time reports become unreliable (proposal §12.3) | Agree logging practice with Sales early |
| Scope large for a small team | Dates slip (proposal §12.3) | One milestone at a time, pilot first |
| Prototype makes work look finished | Expectations too high (proposal §12.3) | Milestone reviews show real progress on the test site |
| Data location not approved | No live environment, no real data | Test data only until the DPO approves (OD-9) |

### 6.4 Progress so far (2026-12-18)

- **M0:**
  - ERD, data dictionary, migration plan and permission matrix written and kept up to date with what is built (M0-6, in review).
  - KPI reference drafted (M0-4).
  - This document (M0-9).
- **M1, built on the test site:**
  - sign-in, set password, idle sign-out, sign-out;
  - Users list; create user with a one-time temporary password;
  - user page with recent activity; edit, change role, deactivate and reactivate; admin reset of temporary passwords;
  - Roles & Permissions, editable by the Administrator with history and restore (OD-2); the Marketing team's roles (OD-5); Change History search;
  - Settings with history and restore; the Lists screen (OD-45);
  - 594 automated database tests with CI.
- **M1, open:**
  - Forgot password (waits on SMTP);
  - backups (waits on OD-46);
  - a check with a test account for each role;
  - the live environment (waits on OD-9).

## 7. Review checklist

For the team's review (tracker M0-9 criterion 5). Each item is answered yes, or with the change needed.

1. The components and how they connect (section 2) match what the team expects to run.
2. The hosting, environments and plans (section 3.3) are agreed, including Singapore for both Vercel functions and Supabase, pending the DPO.
3. The security model (section 4) meets company and RA 10173 expectations.
4. The Vtiger ownership split and flow (sections 5.1–5.2) match what Sales expects; owners are named for the open items in 5.4.
5. The milestone order and dependencies (sections 6.1–6.2) are agreed, and the differences listed under 6.1 are resolved.
6. Owners and target dates are named for the external dependencies in 6.2.
