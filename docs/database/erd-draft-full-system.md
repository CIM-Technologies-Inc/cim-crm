# CIM CRM Whole-System ERD

| | |
|---|---|
| Status | Draft v4 (2026-12-18), for review. v4: **group 1, Settings and lists, is now built** (migration 19, ahead of kickoff §4.2 by the product owner's decision, OD-45), with one shared table for every list. Replaces `erd-system.md` (v1, 2026-12-11) |
| Sources | Kickoff (2026-12-14) §2.1, §5.1, §5.2; Proposal (background only) |
| Built now | **The base system and Settings & Lists (section 1).** Nothing else in section 2 gets a table, migration, form or sample data now (kickoff §1, §4.2) |
| Related | [erd.md](erd.md) (base system, full detail), [data-dictionary.md](data-dictionary.md) §10 (purpose and key fields of each draft entity), [../decisions/open-decisions.md](../decisions/open-decisions.md) |

### Changes from v1

- The file is renamed to match kickoff §5.4. The base system and the draft are now shown separately.
- The draft is grouped by the kickoff's 12 entity groups, not by milestone. The proposal's milestones may change, so they are no longer shown.
- The draft has no column types. Key fields are listed in [data-dictionary.md](data-dictionary.md) §10.
- **Opportunities now stay in Vtiger** (kickoff §5.2). The `opportunities` table is replaced by `opportunity_outcomes`, which holds only the outcome fields read back from Vtiger. Its reference is in `external_record_links`.
- New entities from the kickoff's list:
  - `plan_objectives`
  - `campaign_budgets`
  - `campaign_targets`
  - `sync_retry_queue` (`sync_jobs` is split into `sync_log` and `sync_retry_queue`)
  - `retention_reviews`
- Renamed to the kickoff's terms:
  - `touchpoints` → `campaign_touches`
  - `lead_stage_history` → `lead_status_history`
  - `scoring_factors` → `score_factors`
  - `campaign_channel_results` → `channel_results`
  - `consent_records` → `consents`
  - `report_definitions` → `saved_reports`
- Entities that are not in the kickoff's list are kept only as **candidates**, each with a question (section 4).

---

## 1. Base system and Settings & Lists (built)

Ten tables, designed in full in [erd.md](erd.md): the six base-system tables, plus `settings`, `setting_versions`, `lists` and `list_items` (ERD D17, D18). `auth.users` belongs to Supabase Auth.

```mermaid
erDiagram
    auth_users ||--|| profiles : "identity for"
    profiles ||--o{ user_roles : "is assigned"
    roles ||--o{ user_roles : "is assigned to"
    roles ||--o{ role_permissions : "grants"
    permissions ||--o{ role_permissions : "is granted by"
    profiles |o--o{ audit_logs : "acts in"
    settings ||--o{ setting_versions : "history and restore"
    lists ||--o{ list_items : "contains"
```

How the draft connects to the base system:
- **Owners and creators.** Every draft entity with an owner, creator, assignee, approver or recipient links to `profiles.id`. Those links appear in the diagrams below as `profiles`.
- **Audited changes.** Every audited change writes to `audit_logs`, using `resource_type` plus `resource_id`. These links are generic, so the diagrams don't draw them.
- **Approver roles.** Approval rules can name a role from `roles`.
- **List values.** In the diagrams below, `brands`, `channels`, `industries`, `reasons`, `campaign_types` and `currencies` stand for **items of the built `list_items` table** in that list. A draft table links to one with a two-column foreign key, `(list_key, id)`, so the database refuses an item from the wrong list (ERD D18).

---

## 2. DRAFT: subject to change

> **DRAFT: subject to change.** These are the main entities, their relationships and their link fields only. The groups and entities come from the current draft proposal and may be renamed, merged or dropped. Every open question is listed in section 4 and is recorded in the open decisions file. None of them is decided here.

### 2.0 How the groups connect

An arrow means "refers to".

```mermaid
flowchart LR
    BASE["Base system (built)<br/>profiles · roles · audit_logs"]
    G1["1 Settings and lists (built)"]
    G2["2 Planning"]
    G3["3 Campaigns"]
    G4["4 Online forms"]
    G5["5 Customers"]
    G6["6 Inquiries and leads"]
    G7["7 Follow-up"]
    G8["8 Sales handoff"]
    G9["9 Attribution"]
    G10["10 Workflows and approvals"]
    G11["11 Reporting"]
    G12["12 Privacy"]

    G2 --> G1
    G3 --> G1
    G3 --> G2
    G4 --> G3
    G5 --> G1
    G4 --> G5
    G6 --> G5
    G6 --> G4
    G6 --> G3
    G6 --> G1
    G7 --> G6
    G8 --> G6
    G9 --> G3
    G9 --> G6
    G12 --> G5
    G12 --> G4
    G10 -. "any record, generic link" .-> G6
    G11 -. "reads" .-> G6
    ALL(("every group")) -- "owners, actors, audit" --> BASE
```

### 2.1 Settings and lists

**Built** (section 1). `settings` and `setting_versions` hold the settings; the brand, channel, industry, reason, campaign type and currency lists are items of `list_items`. Changed from v3, where each list was its own table: one table means one screen and one set of functions for every list, and a new list is one row of data.

Still draft, added when their module needs them:

```mermaid
erDiagram
    brands |o--o{ brands : "brand group"
    brands ||--o{ products : "offers (candidate)"
    channels ||--o{ lead_sources : "contains (candidate)"
    currencies ||--o{ currency_rates : "monthly rate (candidate)"
    lead_stages
```

Lists are data. Items are retired, never deleted on screen (retired values nothing used were deleted once by a data patch, 2026-12-28). A brand group could be a parent link on brand items or a link table; that is decided with Campaigns. `lead_stages` (candidate) is used by group 6.

### 2.2 Planning

```mermaid
erDiagram
    profiles ||--o{ marketing_plans : "owns"
    marketing_plans ||--o{ plan_objectives : "states"
    marketing_plans ||--o{ plan_targets : "sets"
    plan_objectives |o--o{ plan_targets : "measured by"
    profiles |o--o{ plan_targets : "target for person"
    brands |o--o{ plan_targets : "target for brand"
    industries |o--o{ plan_targets : "target for segment (Q2)"
```

### 2.3 Campaigns

**Built in part (2026-12-22, migrations 23, 24 and 26).** The base-system ERD now holds `campaigns`, `campaign_list_items` and `campaign_status_changes` ([erd.md](erd.md) D21–D23; [data-dictionary.md](data-dictionary.md) §13). Built differently from this draft: one owner, one budget amount, five fixed expected figures, channels as chosen list items, no plan link and no typed values (Q3–Q5 answered for now, OD-33 to OD-35 interim). Expenses, channel results and tracking links below are still the draft.

```mermaid
erDiagram
    marketing_plans |o--o{ campaigns : "part of"
    campaign_types |o--o{ campaigns : "types"
    brands |o--o{ campaigns : "promotes"
    campaigns ||--o{ campaign_owners : "owned by"
    profiles |o--o{ campaign_owners : "owns"
    campaigns ||--o{ campaign_budgets : "budgeted in"
    currencies ||--o{ campaign_budgets : "in"
    campaigns ||--o{ campaign_expenses : "spends"
    expense_categories ||--o{ campaign_expenses : "classifies"
    currencies ||--o{ campaign_expenses : "in"
    profiles ||--o{ campaign_expenses : "recorded by"
    campaigns ||--o{ campaign_targets : "aims for"
    campaigns ||--o{ campaign_channels : "runs on"
    channels ||--o{ campaign_channels : "used by"
    campaign_channels ||--o{ channel_results : "reports"
    campaigns ||--o{ tracking_links : "tracked by"
    channels ||--o{ tracking_links : "for"
```

### 2.4 Online forms

```mermaid
erDiagram
    brands |o--o{ forms : "branded for"
    campaigns |o--o{ forms : "collects for"
    forms ||--o{ form_versions : "published as"
    profiles ||--o{ form_versions : "published by"
    privacy_notice_versions ||--o{ form_versions : "linked from"
    form_versions ||--o{ form_submissions : "receives"
    tracking_links |o--o{ form_submissions : "brought"
    form_submissions |o--o{ consents : "captured in"
    privacy_notice_versions ||--o{ consents : "shown"
    contacts ||--o{ consents : "gave"
    forms ||--o{ form_events : "views, starts, steps (candidate)"
```

### 2.5 Customers

```mermaid
erDiagram
    industries |o--o{ accounts : "classifies"
    accounts |o--o{ contacts : "employs"
    profiles ||--o{ accounts : "created by"
    profiles ||--o{ contacts : "created by"
```

One company (account) can have many contacts, inquiries and leads (kickoff §5.2).

### 2.6 Inquiries and leads

```mermaid
erDiagram
    contacts ||--o{ inquiries : "makes"
    form_submissions |o--o| inquiries : "creates"
    campaigns |o--o{ inquiries : "generated"
    lead_sources |o--o{ inquiries : "source of"
    profiles |o--o{ inquiries : "owner"
    leads ||--o{ inquiries : "groups"
    contacts ||--o{ leads : "is evaluated as"
    accounts |o--o{ leads : "for company"
    campaigns |o--o{ leads : "original campaign"
    lead_stages ||--o{ leads : "current status"
    profiles |o--o{ leads : "marketing owner, sales rep"
    leads ||--o{ lead_status_history : "moved through"
    reasons |o--o{ lead_status_history : "explains"
    profiles ||--o{ lead_status_history : "changed by"
    leads ||--o{ lead_collaborators : "shared with"
    profiles ||--o{ lead_collaborators : "collaborates"
    leads ||--o{ lead_scores : "scored"
    lead_scores ||--o{ lead_score_details : "explained by"
    score_factors ||--o{ lead_score_details : "factor"
```

### 2.7 Follow-up

```mermaid
erDiagram
    leads ||--o{ activities : "logged on"
    contacts ||--o{ activities : "with"
    profiles ||--o{ activities : "logged by"
    leads |o--o{ tasks : "follow-up for"
    inquiries |o--o{ tasks : "follow-up for"
    campaigns |o--o{ tasks : "work for"
    profiles ||--o{ tasks : "assigned to"
    leads ||--o{ lead_alerts : "flagged (candidate)"
```

### 2.8 Sales handoff

```mermaid
erDiagram
    leads ||--o{ handoffs : "sent to Sales"
    profiles ||--o{ handoffs : "submitted by"
    reasons |o--o{ handoffs : "rejection reason"
    handoffs ||--o| opportunity_outcomes : "outcome read back"
    currencies |o--o{ opportunity_outcomes : "amount in"
    sync_log ||--o| sync_retry_queue : "failed attempt queued"
    external_record_links
```

- `external_record_links` holds the Vtiger record references, so Vtiger IDs never appear on CIM CRM tables (S5).
- `sync_log` and `sync_retry_queue` point at CIM CRM records through generic links (S4).
- Opportunities themselves stay in Vtiger (S6).

### 2.9 Attribution

```mermaid
erDiagram
    contacts ||--o{ campaign_touches : "interacted"
    leads |o--o{ campaign_touches : "credited to"
    campaigns |o--o{ campaign_touches : "credited"
    tracking_links |o--o{ campaign_touches : "via"
    lead_sources |o--o{ campaign_touches : "via"
```

### 2.10 Workflows and approvals

```mermaid
erDiagram
    profiles ||--o{ workflows : "maintained by"
    workflows ||--o{ workflow_runs : "logs"
    approval_rules ||--o{ approval_rule_approvers : "approved by"
    roles |o--o{ approval_rule_approvers : "approver role"
    profiles |o--o{ approval_rule_approvers : "approver person"
    approval_rules ||--o{ approval_requests : "applies to"
    profiles ||--o{ approval_requests : "requested by"
    approval_requests ||--o{ approval_decisions : "decided in"
    profiles ||--o{ approval_decisions : "decided by"
    profiles ||--o{ notifications : "receives"
```

`workflow_runs`, `approval_requests` and `notifications` point at the record they concern through a generic link (S4).

### 2.11 Reporting

```mermaid
erDiagram
    profiles ||--o{ saved_filters : "saves"
    profiles ||--o{ saved_reports : "owns"
    saved_reports ||--o{ report_schedules : "scheduled"
    report_schedules ||--o{ report_runs : "produces (candidate)"
```

KPIs would be calculated in database views, so they are not entities here.

### 2.12 Privacy

```mermaid
erDiagram
    contacts |o--o{ privacy_requests : "subject of"
    profiles |o--o{ privacy_requests : "handled by"
    profiles ||--o{ retention_reviews : "reviewed by"
```

No retention period is set (kickoff §10, OD-8). `retention_reviews` only records that a review happened and what it decided.

### 2.13 Candidates not in the kickoff's list

These are kept in the draft as **candidates only**. Each one needs the team to keep or drop it (Q10).

| Candidate | Group shown in | Why it is in the draft |
|---|---|---|
| `lead_sources` | 1 | The proposal tracks a source under each channel |
| `lead_stages` | 1 | The proposal's lead statuses are configurable data, not code |
| `products` | 1 | The proposal names a product list per brand |
| `currency_rates` | 1 | Monthly USD→PHP conversion for reports (Proposal DP-29) |
| `form_events` | 4 | Form analytics: views, starts, drop-off by step |
| `lead_alerts` | 7 | Alerts for untouched and cold leads (prototype dashboard) |
| `report_runs` | 11 | History of generated scheduled reports |
| `document_sequences` | any | Running numbers such as `CMP-2026-001`, issued by the database (company-standards §9 [Core]) |
| `attachments` | any | Files attached to any record (generic link) |
| `import_jobs`, `import_job_errors` | any | Bulk import of existing contacts and leads |

---

## 3. Draft design choices

These are proposals for review, not decisions.

| # | Choice | Reason |
|---|---|---|
| S1 | Account, contact, inquiry, lead and opportunity are **separate records**. One account has many contacts, inquiries and leads | Kickoff §5.2 |
| S2 | A lead keeps its **original source and campaign permanently**. Later interactions are `campaign_touches` | Proposal (campaign tracking) |
| S3 | Lead status changes go only through `lead_status_history`, with a reason | Proposal (lead lifecycle) |
| S4 | **Cross-module services** (audit, notifications, workflow runs, approvals, attachments, external links, sync log and retry queue) refer to records by `(record_type, record_id)`. **Business records** use real foreign keys | New modules plug in without schema changes. The trade-off is that generic links have no FK, so their functions validate the type and ID |
| S5 | **Vtiger IDs are kept only in `external_record_links`**, never as columns on CIM CRM tables | Keeps Vtiger out of core tables (kickoff §2.1). One unique key per external record makes syncs idempotent (company-standards §7) |
| S6 | **Opportunities stay in Vtiger.** CIM CRM keeps the reference in `external_record_links` and only the outcome fields it reads back, in `opportunity_outcomes` | Kickoff §5.2. The fields and any manual entry before the integration exists are open (Q1) |
| S7 | Amounts are stored with their **currency**. PHP totals are calculated at report time | Proposal (budgets in PHP and USD) |
| S8 | **Typed values** (brand, campaign type, channel, objective, owner) are stored in a `*_typed` column next to the list value. A filled `*_typed` column flags the record for the list to be updated. **On hold:** for brand, campaign type and channel the product owner decided against typed values (OD-57, 2026-12-28); objective and owner are not built | Proposal (lists with typed values) |
| S9 | Lists, statuses, score factors, workflows and approval rules are **data**, deactivated rather than deleted | Kickoff §1: later decisions are absorbed through data and configuration |
| S10 | Personal data sits mainly in `contacts` (and in `form_submissions` answers), so privacy requests have one main place to act | Kickoff §10 (RA 10173) |

## 4. Questions raised by the draft

These are recorded in [open-decisions.md](../decisions/open-decisions.md) (kickoff §12 item 14) as **OD-31 to OD-40 (Q1–Q10)**. Q11 is OD-4. None is answered here.

| Q | Question | Entities affected |
|---|---|---|
| Q1 | Opportunities stay in Vtiger (kickoff), but the proposal also records sales outcomes by hand during the pilot, before the Vtiger link exists. Is manual entry needed? Which outcome fields are read back (status, amount, currency, close date, loss reason)? | `opportunity_outcomes`, `handoffs` |
| Q2 | What is a "segment" for targets: industry, customer type, or something else? | `plan_targets` |
| Q3 | Is a campaign's budget one amount, or several lines (by category, period or currency)? | `campaign_budgets` |
| Q4 | Are campaign targets a fixed set (inquiries, MQLs, pipeline, revenue) or a list of rows? Do they add up to plan targets? | `campaign_targets`, `plan_targets` |
| Q5 | Are objectives a fixed list or written per plan, and do campaigns link to a plan objective? | `plan_objectives`, `campaigns` |
| Q6 | Lead owners: one marketing owner plus one sales rep, or several owners? Collaborators across brands (Proposal DP-31)? | `leads`, `lead_collaborators` |
| Q7 | An existing contact asks about a different brand: is that a new inquiry on the same lead, or a new lead (Proposal DP-20)? | `leads` ↔ `inquiries` |
| Q8 | Sync log and retry queue: separate records, or one record with a status? Real-time or scheduled sync (Proposal DP-27)? | `sync_log`, `sync_retry_queue` |
| Q9 | What does a retention review cover: single records or whole data categories? (Retention periods themselves are OD-8.) | `retention_reviews` |
| Q10 | Keep or drop each candidate in section 2.13? | Candidates |
| Q11 | Do users need team, brand or territory for lead assignment (OD-4)? If yes, a separate link table, not new `profiles` columns | `profiles` (link table) |

## 5. Effect on the base system

None of the draft changes the base-system design (Settings & Lists, now built, was designed to serve it):
- every draft entity can reference `profiles.id` for owners and actors;
- `audit_logs` (generic `resource_type`/`resource_id`) can record events from every group;
- new modules add permission keys as seed rows (for example `campaigns.view`), with no code change to `can()`;
- `profiles` needs no new columns now (Q11, OD-4).
