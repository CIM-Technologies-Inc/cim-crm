# Open Decisions

| | |
|---|---|
| Last updated | 2026-12-21: recorded the Marketing team's requirements document of 2026-12-21 (roles and access, lead owners, the campaign flow) and the product owner's answers: OD-2, OD-5 and OD-36 decided; added OD-47 (Sales stays in Vtiger) and OD-48 (campaign approval). Role names only; the document's staff names are not recorded here. 2026-12-18: added OD-45 (Settings & Lists built ahead of kickoff §4.2) and OD-46 (backup schedule and retention); OD-41 settled; section D now describes the built settings. 2026-12-14: recorded the team's answers of 2026-12-14; follows the kickoff of 2026-12-14. The Sprint Plan is no longer a source |
| Status values | **Decided**: answered; change only by a new decision. **Interim (accepted)**: the team accepted the temporary choice on 2026-12-14; it stays reversible and isolated in one place, and can be revisited. **Open**: still needs an answer |
| Numbering | IDs stay stable and are never reused. The kickoff's §12 items map to IDs as shown in section A. Closed items stay listed for traceability |

## Kickoff §12 → ID

| Kickoff §12 item | ID |
|---|---|
| 1–12 | OD-1 to OD-12 |
| 13 (module list and grouping) | OD-30 |
| 14 (questions raised by the whole-system ERD) | OD-31 to OD-40, plus OD-4 (draft ERD Q1–Q11) |

## A. From the kickoff (§12)

| ID | Question | Status | Answer or interim choice | Blocks |
|---|---|---|---|---|
| OD-1 | Can a user have exactly one role or several? | Interim (accepted) | One current role. Allowing several is a one-index change (ERD D3) | (none) |
| OD-2 | Are role permissions fixed defaults, or editable by an Administrator on screen? | **Decided** 2026-12-21 (product owner); **built in migration 21** (ERD D20) | **Editable on screen by the Administrator.** The roles in OD-5 are the starting defaults. Roles & Permissions becomes a grid of permissions by role: add a role (by copying one), rename, retire and restore a role (never delete), each change in Change History with restore. "Own records only" access is a separate permission (for example, view all leads vs view own leads), not special code. Safeguards: the permission to manage roles cannot be removed from the Administrator role, and the last Administrator cannot be removed (OD-13). Editing needs the new permission `roles.update` (Administrator only); Management sees the screen read-only. A save is refused if another Administrator changed the role first | (none) |
| OD-3 | Can there be several Administrators? Who approves Administrator assignment? | Interim (accepted) | Several allowed. Anyone with `roles.assign` can assign it; no approval step | (none) |
| OD-4 | Profile fields beyond email and display name (team, brand, territory)? Also draft ERD Q11 | Interim (accepted) | Email and display name only. If needed later: a separate link table, not new `profiles` columns | (none) now |
| OD-5 | Final permissions for each of the six roles, including which roles see which modules? Also module registry R2 | **Decided** 2026-12-21 (Marketing requirements document; product owner); **roles built in migration 20** | **The roles follow the Marketing document** (see note C). They replace the six seeded roles: Marketing Director, Marketing Specialist, Marketing Associate and Marketing Intern are added, and Marketing Staff is retired, not deleted. Because the permissions become editable (OD-2), these are starting defaults the team can adjust. Each module adds its own permissions when it is built. **Migration 20 (2026-12-21):** the roles are added and Marketing Staff retired; Management gets view-only admin permissions (users, roles, change history, settings), because "everything" would make it a full Administrator; every other role has none yet; lists stay Administrator only until OD-45. **Still to clarify with Marketing:** Specialists and Associates may export leads but "cannot download"; Interns see only their own records, but all marketing members are to see all leads (OD-36). "Coming soon" modules stay visible to every signed-in user (`permission: null`) | (none) |
| OD-6 | How is the 8-hour idle timeout enforced? | **Decided** 2026-12-14 (team) | **8 hours of inactivity; no maximum session length (OD-23).** Test (free tier): our server-side activity check only. Live (Pro): Supabase's inactivity timeout **plus** the server-side check. See note A. The 8 hours is one documented value and moves to Settings later (section D) | (none) |
| OD-7 | Who can view and **export** change history? | Interim (accepted) | View = `audit_logs.view` (Administrator). No export | Export feature |
| OD-8 | Retention period for user and audit records? | Interim (accepted) 2026-12-14 | **Everything is kept; nothing is deleted automatically.** A retention period needs DPO and business approval (kickoff §10) | Any purge job |
| OD-9 | Supabase region and Vercel locations approved by the DPO? | **Open: DPO approval pending** | Team choice 2026-12-14: **Supabase Southeast Asia (Singapore)**, Vercel functions in Singapore. **Vercel functions set to Singapore (`sin1`) in `vercel.json` on 2026-12-17; before that they ran in Vercel's default region, Washington D.C. (`iad1`).** Vercel caches static files worldwide; this should be mentioned to the DPO. Until the DPO approves, test project and test data only | **Creating the live project**; loading real staff data |
| OD-10 | Supabase and Vercel plans, and their backup/restore capabilities? (now includes the old OD-28) | **Decided** 2026-12-14 (team) | **Live: Supabase Pro (US$25/month) and Vercel Pro (US$20/month)**, prices as stated by the team. **Test: free tiers.** Backups: there is no paid backup plan yet, so we use the free-plan practice in note B. The Pro plan's backups are documented when live is created | (none) |
| OD-11 | Custom lockout beyond Supabase rate limits? Approved password rules and reset-link expiry? | Interim (accepted) | Supabase Auth's settings, **documented but not treated as approved**. No custom lockout. Generated temporary passwords: 16 random characters. **Test project settings read on 2026-12-14** (`supabase config diff`): minimum password length 6, no character requirements, reset link valid 1 hour (`otp_expiry` 3600), secure password change off, site URL `http://localhost:3000`, default reset email template. Shown to users from `src/config/password-rules.ts`, which must be kept in step | Final password-rules text |
| OD-12 | How does the Administrator hand over the temporary password? Should an unused one expire? | **Decided** 2026-12-14 (team) | Handed over **in person or by chat**. Never in the same message as the email address, and the chat message is deleted after first sign-in. **An unchanged temporary password expires 24 hours after it was set.** The 24 hours must be changeable in system Settings: for now it is one database value, moving to Settings later (section D, ERD D16). "Forgot password" still works for these users | (none) |
| OD-30 | Is the module list and grouping in kickoff §8.2 confirmed? | Interim (accepted) 2026-12-14 | Used as written, in [module-registry.md](../architecture/module-registry.md). Changing it means editing one file | (none) |

**Note A (OD-6).** Supabase Auth's inactivity timeout needs the **Pro plan or above** ([docs](https://supabase.com/docs/guides/auth/sessions)). It counts time since the session was last **refreshed**, and supabase-js refreshes automatically while a tab is open. So that setting alone never signs out an idle user who has a tab open.
- **Our server-side check:** an HttpOnly cookie records the last real user request. The Next.js proxy (`src/proxy.ts`, called middleware before Next.js 16) signs the user out on the server after 8 hours with no activity. This works on any plan and is the main control in both environments.
- **Live:** Supabase's own 8-hour timeout is added on Pro as a second layer.

**Note B (OD-10, backups while there is no paid backup plan).**
- **Schema:** rebuilt from the migration files. The code repository is its backup (OD-24).
- **Data:** a scheduled export with the Supabase CLI (`supabase db dump`). It is automated once a repository exists, and run by hand until then. Exports are kept encrypted, with restricted access.
- **Restore test:** load one export into a local database, and document the steps.
- **When live moves to Pro:** switch to Pro's automatic backups and document how long they are kept.
- **Risk now:** low. The test project holds made-up data only.

**Note C (OD-5, roles and access from the Marketing requirements document of 2026-12-21).** Starting defaults; adjustable once OD-2 is built.

| Role | Access | Restrictions |
|---|---|---|
| Management | Everything | None |
| Marketing Director | All marketing data | None. Gives final approval (campaigns OD-48, the marketing plan, deletion requests) |
| Marketing Manager | All marketing data, except approval | Cannot approve. Can edit the marketing plan |
| Marketing Specialist | Marketing dashboard; campaigns; leads (view, add, import, export); all analytics and reports | Cannot delete, download or copy files or campaigns. No settings. Cannot see the budget of campaigns they don't own |
| Marketing Associate | Same as Marketing Specialist | Same as Marketing Specialist |
| Marketing Intern | Add or import leads and create campaigns, subject to the Director's approval | Only the campaigns and leads they created. Cannot delete, download or copy. No settings. No budgets at all |
| Sales Manager and Sales Representative | Assign leads, update status, download (the document lists Sales teams per brand) | Cannot delete. Sales work happens in Vtiger for now (OD-47) |
| Administrator | Users, roles, settings and lists (system administration) | Not in the Marketing document; kept for running the system |

Deletion requests: the Director approves them. The system itself never deletes records; it retires and restores them, so a "deletion" is a retire done after approval. Who carries it out is still to be named.

## B. Found while drafting the design

| ID | Question | Status | Answer or interim choice |
|---|---|---|---|
| OD-13 | For the "last active Administrator" rule, is "Administrator" anyone who holds `roles.assign`? | Interim (accepted) | Yes (ERD D5). Code never checks role names |
| OD-14 | Should change history store IP address / device, or failed sign-in attempts? | Interim (accepted) | Not stored; rely on Supabase Auth logs (personal data under RA 10173) |
| OD-15 | Can users change their own sign-in email? | Interim (accepted) | No. The profile email follows Auth by trigger, and any change is audited without values |
| OD-16 | Can a user deactivate their own account? | Interim (accepted) | No |
| OD-17 | Can users edit their **own** display name without `users.update`? | Interim (accepted) | No |
| OD-18 | Does `users.deactivate` also cover **reactivate**? | Interim (accepted) | Yes |
| OD-19 | If `users.create` / `roles.assign` are later delegated, may delegates give only roles with no more permissions than their own? | Interim (accepted) | Not needed now (Administrator only). **Since OD-2 (migration 21)** an Administrator can give any role these permissions on screen; the screen warns that this gives the role Administrator powers, but no "no more than your own" rule is enforced |
| OD-22 | Environments: test and live, or a separate UAT as well? | **Decided** 2026-12-14 (team) | **Test and live only** |
| OD-23 | Is there an **absolute** session limit (sign in again after N hours even if active)? | **Decided** 2026-12-14 (team, for now) | **No maximum** for now |
| OD-24 | Source control: which GitHub organisation and repository, and which work-item key for commits? | Repository decided 2026-12-15; work-item key open | **GitHub: `CIM-Technologies-Inc/cim-crm` (private), branch `main`**, first pushed 2026-12-15. The work-item key for commits is still to be decided |
| OD-25 | Which permission allows **Reset temporary password**? | Interim (accepted) | `users.update` |
| OD-26 | Can an Administrator reset their **own** temporary password from User Management? | Interim (accepted) | No; use Forgot password |
| OD-44 | Develop with a local Supabase (needs Docker Desktop) or directly against the test project? | **Decided** 2026-12-14 (team) | **Against the test project, no Docker.** Docker is a developer-laptop tool only and never part of the deployed system (Vercel + Supabase). Migrations are applied to the test project with the Supabase CLI and fixed forward. The database password stays out of `.env.local` and is typed only when the CLI asks. Docker can be added later if needed |
| OD-45 | Build Settings & Lists (tracker M1-7, M1-8) now, although kickoff §4.2 says "do not build now"? | **Decided** 2026-12-17 (product owner), **for the team's review** | **Built ahead of plan, with defaults that can be changed later as data** (migration 19; ERD D17, D18): two settings only, Idle sign-out (8 h) and Temporary password expiry (24 h), each with history and restore; six lists (Brands, Channels, Industries, Reasons, Campaign types, Currencies), **empty** for the team to fill; items retired, never deleted, names unique per list; alphabetical order; Administrator only (`settings.view`, `settings.update`, `lists.update`). **Still to confirm:** the allowed ranges, idle sign-out **1–24 hours** and temporary password **1–72 hours** (proposed by the developer); whether the Marketing Manager also maintains lists (proposal §13, §14 "Lists and Settings"). No other module is built ahead. **List values (2026-12-22, migration 22):** Brands (19), Channels (the 20 lead sources), Industries (5) and a new Regions list (6) loaded from the Marketing requirements, by the product owner's decision; Reasons, Campaign types and Currencies still to come from Marketing |
| OD-47 | Do Sales teams work in CIM CRM or in Vtiger? (raised by the Marketing requirements document, whose lead flow has Sales accepting, assigning and updating leads) | **Decided** 2026-12-21 (product owner) | **Sales work in Vtiger**, especially once the integration exists (M6). Marketing hands leads to Vtiger, and CIM CRM reads the outcome back (Handed to Sales, Won, Lost; OD-31). **Moving Sales into CIM CRM is being considered** once Marketing is settled, so the design keeps that open: the Sales Manager and Sales Representative roles stay (with few permissions for now); a lead's owner can be a Sales user; each lead keeps its Vtiger ID. Sales time limits in the document (for example, a decision within 24 hours) can only be measured from times read back from Vtiger (OD-31) |
| OD-48 | Which campaigns need the Director's approval? | **Decided** 2026-12-21 (product owner, following the Marketing requirements document); **built** 2026-12-22 (migration 23) | **The Director approves every campaign** before any leads are added (the document's lead flow). The document's budget threshold is only a proposal with no amount set, so it becomes a setting: **Campaign approval threshold, default 0** (every campaign needs approval). If the Director sets an amount later, the setting changes, not the code. The Marketing Manager can never approve |
| OD-50 | Does a campaign submitted by someone who can approve still wait for approval? | **Decided** 2026-12-22 (product owner, "decision B"); **built** (migration 23) | **No: it is approved on submission.** The Director does not approve their own campaigns twice. The timeline shows "Submitted for approval", then "Approved on submission" with the reason. The same happens when the budget is below the approval threshold (OD-48) |
| OD-51 | What can Management do with campaigns? | **Decided** 2026-12-22 (product owner, "decision C"); **built** (migration 23) | **See every campaign and every budget, but not change or approve them.** Note C gives Management "everything"; as with the admin area (OD-5), Management gets view access and each change permission is added only if asked for |
| OD-52 | Do campaigns have a team? | **Decided** 2026-12-22 (product owner, following the Marketing requirements document); **built** (migration 23) | **No team field.** A campaign has one owner (an active user whose role can create campaigns). Teams can be added later as a new table without changing campaigns (ERD D21) |
| OD-53 | Is a user's position (job title in the office) separate from their role? | **Decided** 2026-12-28 (product owner); **built** (migration 27) | **Yes.** The role is what someone can do in the system; the position is their job title, for information only, and never gives access. The position starts as the role's name and follows it when the role changes, until it is typed by hand; a typed position is kept. Emptying it goes back to the role's name. Changed with `users.update`. Typed text with suggestions, not a managed list (data dictionary §15) |
| OD-54 | Spend against budget (tracker M2-4): which expense categories, how actual spend at close is set, and how the 90% alert works | **Decided** 2026-12-28 (product owner, accepting the recommendations); **built** (migration 28) | **Categories:** the proposal's 8 examples as editable starting values, **to be confirmed with Finance** (task M0-3, still open). **Actual spend at close:** the total of the recorded actual costs, not typed. **Committed and actual** costs; a committed cost is marked as paid. **90% alert:** committed + actual against the budget, on screen only (campaign page and list tag); an email or in-app notification waits for the Notifications module, because the application sends no email. Next slices: channel results (monthly), then tracking links with Form Studio (data dictionary §13.7) |
| OD-55 | Channel results (tracker M2-4): how figures get in, which rates, who enters them and when | **Decided** 2026-12-28 (product owner, accepting the recommendations); **built** (migration 29) | **Typed in by hand**, one entry per channel per month, until the proposal's discussion point 16 (which channels can give reliable data by integration or export) is answered. Figures: reach, impressions, clicks, engagements, registrations, each optional. **Engagement rate = engagements ÷ reach** (the proposal's formula), labelled on screen; **still to be confirmed by Marketing** (reach or impressions), and a change needs no data change. **Cost per click and cost per lead at campaign level** (costs have no channel). Entered by campaign editors and by the owner or creator (Interns included), **only while approved**; closed campaigns do not change (data dictionary §13.8) |
| OD-56 | Does the Administrator get campaign access? | **Decided** 2026-12-28 (product owner) | **No.** The Administrator keeps no `campaigns.*` permissions, as built in migration 23: campaigns are Marketing's work. Nobody can change their own role's permissions, so this holds unless someone else changes the Administrator role |
| OD-57 | Can users type list values that are not on the list, and how are duplicates such as "fb" and "Facebook" avoided? | **Decided** 2026-12-28 (Marketing team's request; product owner accepting the recommendations); **built** (migration 30) | **Yes, on Brand, Campaign type, Channels, Industries and Regions** (and lead fields when Leads is built); not Currencies or Expense categories (Finance to confirm, M0-3). Anyone who can create or edit campaigns adds a value; it is **usable at once by everyone** and marked for review. The same name or a known other name is used instead; similar names are offered first. **Review: new permission `lists.review`** for the Administrator, Marketing Director and Marketing Manager: keep, merge into another value (moves past campaigns too and remembers the merged name as another name), or mark as not the same. Nothing is merged automatically (data dictionary §16) |
| OD-46 | Automatic backups (OD-10 note B, tracker M1-3): how often, and how long is each backup kept? | Open | No interim choice: a retention period needs business and DPO approval (OD-8). Until decided, no automatic export runs; the schema can always be rebuilt from the migrations |
| OD-49 | Keep the Reasons list on Settings & Lists, although nothing uses it yet? | **Decided** 2026-12-23 (product owner) | **Hidden until a module uses it.** The list stays in the database (kickoff §7 names it) for the Leads and Handoffs modules: why a lead was disqualified or lost, why Sales rejected a handoff. It is not shown on Settings & Lists until then, and its values are to be agreed with Marketing at that time. The one test item, "Sample Reason", was deleted from the test project on 2026-12-23 at the product owner's request, and so was "Sample Campaign Type" once no campaign used it: test data only, an exception to "items are retired, never deleted" (OD-45). Campaign types came from the product owner on 2026-12-23 (migration 26) |

## C. Questions from the whole-system draft ERD (kickoff §12 item 14) and the module registry

The draft ERD Q numbers and registry R numbers are kept in their source docs. OD-33 to OD-35 now have **interim answers**: Campaigns (migration 23) was built one way, for the team's review. The others do not affect what is built yet.

| ID | Source | Question | Status |
|---|---|---|---|
| OD-31 | ERD Q1 | Opportunities stay in Vtiger (kickoff), but the proposal also records sales outcomes by hand during the pilot. Is manual entry needed before the Vtiger link exists? Which outcome fields are read back? | Open |
| OD-32 | ERD Q2 | What is a "segment" for targets (industry, customer type, other)? | **Partly answered** 2026-12-21 (Marketing requirements): plans target **industries** and **regions** (both now lists, migration 22). Still open: whether targets are set per industry, per region, or both |
| OD-33 | ERD Q3 | Is a campaign budget one amount, or several lines (by category, period or currency)? | **Interim: built this way, for the team's review** (2026-12-22, migration 23). **One amount with one currency** on the campaign. If budget lines are needed later, they become a new table (`campaign_budgets`) without changing what exists (ERD D21) |
| OD-34 | ERD Q4 | Are campaign targets a fixed set or a list of rows? Do they add up to plan targets? | **Interim: built this way, for the team's review** (2026-12-22, migration 23). **A fixed set of five expected results** on the campaign: leads, MQLs, SQLs, won deals and revenue (from the Marketing requirements). Whether they add up to plan targets waits for Planning (not built) |
| OD-35 | ERD Q5 | Are objectives a fixed list or written per plan? Do campaigns link to a plan objective? | **Interim: built this way, for the team's review** (2026-12-22, migration 23). **Written per campaign** as text, with no link to a plan objective, because Planning is not built. A link can be added when it is |
| OD-36 | ERD Q6 | Lead owners: one marketing owner plus one sales rep, or several? Collaborators across brands (Proposal DP-31)? | **Decided** 2026-12-21 (Marketing requirements document): **one owner per lead**; all marketing members can see all leads (but see OD-5 on Interns). Once Sales accepts a lead, a Sales Representative becomes its owner (in Vtiger for now, OD-47). Default owners are set per brand |
| OD-37 | ERD Q7 | An existing contact asks about a different brand: new inquiry on the same lead, or a new lead (Proposal DP-20)? | Open |
| OD-38 | ERD Q8 | Sync log and retry queue: separate or one record with a status? Real-time or scheduled sync (Proposal DP-27)? | Open |
| OD-39 | ERD Q9 | What does a retention review cover: single records or whole data categories? | Open |
| OD-40 | ERD Q10 | Keep or drop each candidate entity in the draft ERD §2.13? | Open |
| OD-41 | Registry R1 | Should the **Settings & Lists** placeholder be hidden from non-admins? Kickoff §8.2 gives placeholders `permission: null`; §8.5 says the admin area is permission-protected | **Settled 2026-12-17 by OD-45:** the page is built and needs `settings.view`, so the menu item is hidden from users without it |
| OD-42 | Registry R3 | Icon set: Lucide (`lucide-react`)? | Open. Interim: Lucide |
| OD-43 | Registry R4 | Home at `/home` (with `/` redirecting) or at `/`? | Open. Interim: `/home` |

ERD Q11 is OD-4, and registry R2 is part of OD-5.

## D. Values on the Settings screen

Built 2026-12-17 (OD-45, migration 19). Each value is a setting an Administrator can change on **Administration › Settings & Lists**, with history and restore. The code keeps a fallback only for when the setting can't be read.

| Value | Default | Allowed (proposed, OD-45) | Read by | Fallback |
|---|---|---|---|---|
| Idle sign-out | 8 hours | 1–24 hours | `my_account_state()` → proxy, on every request (OD-6) | 8 hours (`DEFAULT_IDLE_TIMEOUT_HOURS` in `src/config/session.ts`) |
| Temporary password expiry | 24 hours | 1–72 hours | `temporary_password_lifetime()` → sign-in hook, proxy, User Management (OD-12, ERD D16). A change also applies to temporary passwords already given out | 24 hours (`private.setting_integer`) |

## E. Closed

| ID | Question | Outcome |
|---|---|---|
| OD-20 | MFA? | **Closed 2026-12-11.** Not in scope (kickoff §7.1: "No multi-factor authentication for now"). Supabase TOTP MFA can be added later without a schema change |
| OD-21 | When does an invited user become active? | **Withdrawn 2026-12-11.** There are no invitations |
| (old OD-13) | Cancel or resend invitations? | **Withdrawn 2026-12-11.** No invitations |
| OD-27 | ERD scope for later modules | **Closed 2026-12-14.** The kickoff now requires a whole-system draft ([erd-draft-full-system.md](../database/erd-draft-full-system.md)), with only the base system built |
| OD-28 | Backups and a restore test (from the old Sprint Plan) | **Merged into OD-10 on 2026-12-14** (note B) |
| OD-29 | Workflow actions needing tasks and owned records (from the old Sprint Plan) | **Withdrawn 2026-12-14.** Workflows are only a placeholder now |
