# M1A Implementation Plan (DRAFT, for review)

| | |
|---|---|
| Version | Draft v3 (2026-12-14). Follows the kickoff of 2026-12-14, which covers three parts: the ERD, the base system, and module placeholders. The Sprint Plan is no longer a reference |
| Timing | The kickoff sets no dates. The team gives tasks one at a time (kickoff §13) |
| Sources | Kickoff (2026-12-14); Proposal and `prototype-dashboard.png` (background and style only, kickoff §14) |

## 1. Current repository state (re-checked 2026-12-14)

| Item | Found |
|---|---|
| Files | `docs/reference/` (kickoff, proposal, prototype image) and the design docs in `docs/` |
| Version control | **GitHub `CIM-Technologies-Inc/cim-crm`** (OD-24) |
| Framework / package manager | None yet. Node 24 and npm/pnpm are installed on the dev machine |
| Supabase config, migrations, auth code, UI, deployment settings, `.env` | None |

## 2. The three parts

| Part | What is built | What is only documented |
|---|---|---|
| 1. ERD and data model | Base-system tables (migrations) | The whole-system draft ([erd-draft-full-system.md](../database/erd-draft-full-system.md)): no tables |
| 2. Base system | Sign-in, forced password change, idle sign-out, forgot/reset password, users, roles, permissions, User Management, Roles & Permissions (view only), Change History | (nothing) |
| 3. Module placeholders | Application shell, navigation, Home placeholder and one "coming soon" page per future module, all generated from `src/config/modules.ts` | No business logic, tables, forms or sample data |

## 3. Proposed structure

Follows kickoff §3.1. No `features/` folders are created for future modules: a placeholder has a registry entry and a route only.

```text
src/
  app/
    (auth)/login, forgot-password, set-password, reset-password, auth/callback
    (app)/layout.tsx                    # shell: header, grouped navigation, user menu
    (app)/home/                         # Home placeholder (layout from the prototype image)
    (app)/admin/users, admin/roles, admin/change-history
    (app)/[module]/                     # one dynamic route renders every "coming soon" page from the registry
  proxy.ts                              # Next.js 16 name for middleware: session refresh, 8h idle, must_change_password redirect
  components/
    ui/                                 # table, filters, dialog, form field, badge, pagination, card
    shell/                              # header, navigation, user menu, placeholder page
  config/
    modules.ts                          # module registry (kickoff §8.2)
    session.ts                          # IDLE_TIMEOUT_HOURS = 8 (one documented value, kickoff §4.2)
  features/  auth/ users/ roles/ permissions/ audit/
  lib/
    supabase/                           # browser client, server client, admin client (server-only)
    authorization/                      # can(), requirePermission()
    auth/                               # temporary password generator (server-only)
    validation/                         # zod schemas
  types/
supabase/
  migrations/  seed/ (bootstrap admin, test users)  tests/ (pgTAP)  config.jsonc
docs/  architecture/ database/ security/ decisions/ reference/
```

- **Proxy (Next.js 16).** `src/proxy.ts` replaces `middleware.ts`. It runs on Node.js and does quick checks and redirects only; the bundled Next.js docs say it must not be the only authorization, which matches this design: the database (RLS, hook) and server-side `can()` checks remain the real controls. Pages that read session cookies sit inside `<Suspense>` (Cache Components).
- **Theme.** The prototype's colours are Tailwind theme tokens (`brand-primary` and similar), set in one place (kickoff §8.1).
- **Tooling, accepted 2026-12-14:** **pnpm**, **Zod**, **@supabase/ssr**, **Vitest**, **pgTAP** via `supabase test db --remote` against the test project (if that still needs Docker: a small Node runner that runs the pgTAP files inside a rolled-back transaction; settled at the start of Slice B), **Playwright + axe-core**, **ESLint + Prettier**. Icons: Lucide, an interim choice (OD-42).

## 4. Slices and dependencies

| Slice | Steps | Depends on | Review gate |
|---|---|---|---|
| **A. Foundation and design** | **A1 docs:** base-system ERD, whole-system draft ERD, data dictionary, permission matrix, migration plan, open decisions *(done in draft)*. **A2:** module registry draft, for review ([module-registry.md](module-registry.md), done in draft). **A3:** `git init`; Next.js + TS + Tailwind scaffold; lint, format and type check; README; `.env.example` *(done 2026-12-14: Next.js 16.5.1, local git, `pnpm check` and `pnpm build` pass)*. **A4:** Supabase CLI (3.6, dev package) linked to the test project, no Docker (OD-44) *(linked 2026-12-14)*; the three Supabase clients *(done 2026-12-14: `src/lib/supabase/` browser, server and server-only admin clients; both keys checked with read-only calls)* | A3 needs a repository (OD-24: none yet) | **ERDs, permission matrix and module registry approved before any schema** (kickoff §13 step 8) |
| **B. Database and security** | **B1:** migrations 1–5 (tables). **B2:** migrations 6–7 (authorization functions, RLS). **B3:** migrations 8–9 (auth triggers, admin RPCs). **B4:** migration 10 (seed). **B5:** pgTAP tests for kickoff §9 "Database and RLS" and "Forced password change". B5 also checks **how Supabase Auth updates `auth.users`** on create, on an admin password set and on a user password change, because ERD D6 and D8 depend on it. **B6:** temporary-password expiry tests (ERD D16): a password sign-in is refused after the lifetime; a refresh of an open session is refused; a recovery (Forgot password) sign-in still works; an Administrator reset starts a new 24 hours; the lifetime is read only from `temporary_password_lifetime()`. B6 also confirms the custom access token hook works on the free plan | A approved, A4 | Tests pass |
| **C. Authentication and User Management** | **C1:** login page with every state (kickoff §7.2), plus "Your temporary password has expired. Please contact the Administrator." (OD-12): return to the requested page, show/hide password, autocomplete. **C2:** "Set your password" page + proxy lock. **C3:** session and 8h idle handling (OD-6). **C4:** forgot/reset password, active users only, rules shown first (kickoff §7.3). **C5:** `can()` helper and protected admin layout. **C6:** user list, with search, filter, sort and paging on the server, and the "Password not yet changed" and "Temporary password expired" indicators. **C7:** create user (temporary password shown once). **C8:** user detail: role change, deactivate/reactivate, reset temporary password, per-user history. **C9:** Roles & Permissions (view only). **C10:** Change History screen | B. C4's password-rules text uses Supabase's settings until OD-11 is final | Demo each screen |
| **D. Shell and placeholders** | **D1:** shell (header in the prototype style, grouped navigation that collapses on small screens, user menu with sign-out). **D2:** navigation and routes generated from the registry. **D3:** "coming soon" placeholder page. **D4:** Home placeholder with empty, labelled areas and no numbers | A2 approved; C2 (pages need a signed-in user with a changed password) | Demo |
| **E. Verification** | Unit, integration, RLS, UI, accessibility and responsive checks. Registry tests: every entry has a route and a nav item; adding, renaming or removing an entry needs no other code change. Tests with a test account for each of the six roles. Build, lint and type check. Demonstration checklist | C, D | Demo to the team |

D can start once C2 exists. It does not need the User Management screens.

**Needs action outside the code (in parallel):**
- the test Supabase (Singapore) and Vercel projects on the free tiers (OD-9, OD-10);
- the free-plan backup practice: a scheduled data export and one restore test (OD-10 note B);
- DPO approval of the Singapore region **before** the live project is created on Pro (OD-9).

The app sends **no email**. Only Supabase Auth sends the password-reset email, and its template, sender and link expiry are documented (kickoff §4.2, §7.3).

## 5. Leaving room for later modules (kickoff §4.3), with nothing built

- `can()` and permission keys are generic. A module's keys (for example `campaigns.view`) are new seed rows.
- `audit_logs` is generic, so later modules add new `action` values.
- Navigation comes from the module registry. A module is added, renamed, regrouped, hidden or removed by editing one file.
- User status and role changes are single, audited database operations, so later features can react to them (for example, never notifying deactivated users).
- How a module adds its own migrations: [migration-plan.md](../database/migration-plan.md) §5.

## 6. Points where the sources differ

| Topic | Sources | Followed |
|---|---|---|
| Opportunities | Kickoff §5.2 keeps opportunities in Vtiger. The proposal also records outcomes in CIM CRM by hand during the pilot | Kickoff in the draft ERD (S6). The pilot question is recorded (draft ERD Q1) |
| Seed folder | Kickoff §3.1 suggests `supabase/seed/`. Roles and permissions must exist in every environment, including live | Roles and permissions are seeded in a migration. `supabase/seed/` holds the bootstrap-admin and test-user scripts ([migration-plan.md](../database/migration-plan.md) §2) |
| Table naming | company-standards §6 suggests PascalCase ([TBD]); the kickoff uses snake_case | Kickoff |
| Idle timeout | company-standards §5 suggests 30 min ([TBD]); the kickoff says 8h | 8h (requirement) |
| Status value casing | company-standards §9 [Default] `UPPER_SNAKE_CASE`; kickoff §7.5 `active`/`deactivated` | Kickoff values |
| Environments | company-standards DEV/UAT/PROD [Default]; the kickoff says development/test and production/live | Kickoff; flagged OD-22 |
