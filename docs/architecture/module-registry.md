# Module Registry

| | |
|---|---|
| Status | **v1 approved by the team on 2026-12-14** (kickoff §13 review gate); built as `src/config/modules.ts`. **v2 (2026-12-18):** Settings & Lists is now available and needs `settings.view` (OD-45), which settles R1 / OD-41. OD-42 and OD-43 remain open with interim choices. **v3 (2026-12-23):** Campaigns is available (migration 23); its entry opens with either of two permissions, so `permission` may now be a list; the sidebar shows the modules still to come in one collapsible "Coming soon" group |
| Sources | Kickoff (2026-12-14) §4.3, §8.2–§8.5, §9 "Shell and placeholders" |
| Module list | Taken as written in kickoff §8.2. The team accepted it for now on 2026-12-14 (kickoff §12 item 13) |
| Rule | **This one file is the only place modules are listed.** Navigation, routes and placeholder pages are generated from it. Adding, renaming, regrouping, hiding or removing a module means editing this file and nothing else |

## 1. Fields

| Field | Type | Purpose |
|---|---|---|
| `key` | string, unique, snake_case | Stable key. Never renamed, even if the label changes |
| `label` | string | Display name in the navigation and page title |
| `group` | one of the groups in §2, or `null` | Navigation group. `null` = shown at the top, outside any group (Home) |
| `path` | string, unique, starts with `/` | Route |
| `icon` | string | Icon name from the icon set (proposed: [Lucide](https://lucide.dev/icons), R3) |
| `status` | `available` \| `coming_soon` | `available` = a built page. `coming_soon` = the generic placeholder page |
| `permission` | permission key, list of keys, or `null` | Permission needed to see the entry; with a list, **any one** of them is enough. `null` = every signed-in, active user who has changed their password |
| `description` | string, one sentence | Shown on the placeholder page |

## 2. Groups (in navigation order)

1. *(no group)*: Home
2. Plan & Execute
3. Manage & Convert
4. Measure & Control
5. Administration

## 3. Entries

| # | key | label | group | path | icon | status | permission | description |
|---|---|---|---|---|---|---|---|---|
| 1 | `home` | Home | — | `/home` | `house` | available (placeholder dashboard, §8.4) | `null` | Your marketing dashboard will appear here. |
| 2 | `marketing_planning` | Marketing Planning | Plan & Execute | `/planning` | `calendar-range` | coming_soon | `null` | Plan marketing activities and set targets for each period. |
| 3 | `campaigns` | Campaigns | Plan & Execute | `/campaigns` | `megaphone` | **available** (migration 23, 2026-12-22) | `campaigns.view` or `campaigns.view_own` | Plan campaigns, get them approved, and record how they did. |
| 4 | `channels_tracking` | Channels & Tracking | Plan & Execute | `/channels` | `link` | coming_soon | `null` | Track results from each marketing channel and campaign link. |
| 5 | `online_forms` | Online Forms (Form Studio) | Plan & Execute | `/forms` | `clipboard-list` | coming_soon | `null` | Build online forms that collect inquiries. |
| 6 | `inquiries` | Inquiries | Plan & Execute | `/inquiries` | `inbox` | coming_soon | `null` | Receive and respond to customer inquiries. |
| 7 | `accounts_contacts` | Accounts & Contacts | Plan & Execute | `/accounts` | `building-2` | coming_soon | `null` | Keep the companies and people you market to in one place. |
| 8 | `leads` | Leads | Manage & Convert | `/leads` | `target` | coming_soon | `null` | Qualify leads and follow their progress. |
| 9 | `follow_ups` | Follow-ups | Manage & Convert | `/follow-ups` | `list-checks` | coming_soon | `null` | Plan and record follow-up calls, emails and meetings. |
| 10 | `sales_handoff` | Sales Handoff (Vtiger) | Manage & Convert | `/handoff` | `handshake` | coming_soon | `null` | Hand qualified leads to Sales in Vtiger and see the outcome. |
| 11 | `expenses` | Expenses | Measure & Control | `/expenses` | `receipt` | coming_soon | `null` | Record and track marketing expenses. |
| 12 | `workflows` | Workflows | Measure & Control | `/workflows` | `workflow` | coming_soon | `null` | Automate routine steps and reminders. |
| 13 | `approvals` | Approvals | Measure & Control | `/approvals` | `badge-check` | coming_soon | `null` | Request and give approvals. |
| 14 | `reports_analytics` | Reports & Analytics | Measure & Control | `/reports` | `chart-column` | coming_soon | `null` | View dashboards and reports on marketing performance. |
| 15 | `admin_users` | Users | Administration | `/admin/users` | `users` | **available** | `users.view` | Create and manage user accounts. |
| 16 | `admin_roles` | Roles & Permissions | Administration | `/admin/roles` | `shield-check` | **available** (editable with `roles.update` since migration 21, OD-2) | `roles.view` | Manage roles and what each one is allowed to do. |
| 17 | `admin_change_history` | Change History | Administration | `/admin/change-history` | `history` | **available** | `audit_logs.view` | See who changed what, and when. |
| 18 | `admin_settings` | Settings & Lists | Administration | `/admin/settings` | `settings` | **available** (since 2026-12-17, OD-45) | `settings.view` or `lists.update_marketing` (Lists tab only, Marketing Director, migration 32) | Change system settings and the editable lists. |

The descriptions are draft wording for the team to correct. They describe purpose only and promise no specific features.

## 4. Proposed file (`src/config/modules.ts`)

Shown here for review only. It is created with the project scaffold.

```ts
import type { PermissionKey } from "@/lib/authorization/permission-keys"; // the 7 seeded keys

export const MODULE_GROUPS = [
  "Plan & Execute",
  "Manage & Convert",
  "Measure & Control",
  "Administration",
] as const;

export type ModuleGroup = (typeof MODULE_GROUPS)[number];
export type ModuleStatus = "available" | "coming_soon";

export interface ModuleEntry {
  key: string;
  label: string;
  group: ModuleGroup | null;
  path: `/${string}`;
  icon: string;
  status: ModuleStatus;
  permission: PermissionKey | null;
  description: string;
}

export const MODULES = [
  {
    key: "home",
    label: "Home",
    group: null,
    path: "/home",
    icon: "house",
    status: "available",
    permission: null,
    description: "Your marketing dashboard will appear here.",
  },
  {
    key: "campaigns",
    label: "Campaigns",
    group: "Plan & Execute",
    path: "/campaigns",
    icon: "megaphone",
    status: "available",
    permission: ["campaigns.view", "campaigns.view_own"],
    description: "Plan campaigns, get them approved, and record how they did.",
  },
  // … the other 16 entries from §3, in the same order
] as const satisfies readonly ModuleEntry[];
```

## 5. How the application uses it

| Concern | Behaviour |
|---|---|
| **Navigation** | Built from `MODULES`: grouped in `MODULE_GROUPS` order, with entries in file order. An entry is shown when `permission` is `null` or the user holds it, or one of them when it is a list (from `my_permissions()`). A group with no visible entries is hidden. Available modules stay in their groups; the placeholder entries are gathered in one collapsible **"Coming soon (N)"** group, worded rather than shown by colour (kickoff §8.3), which opens by itself when one of its pages is the current page. The navigation collapses on small screens |
| **Placeholder routes** | One catch-all route, `(app)/[...slug]`, looks up the requested path in the registry. A `coming_soon` entry renders the placeholder page: label, description and "Coming soon" badge, and nothing else. An unknown path returns "Page not found". Built pages (`/home`, `/admin/users`, …) are real routes and take precedence |
| **Access** | Every page, placeholder or built, needs a signed-in, active user who has changed their password (proxy, kickoff §8.3). Built admin pages also check `can()` on the server. **Hiding a navigation item is not authorization** (kickoff §6.1). Placeholder pages read no data and call no server actions |
| **Hiding a module** | Remove its entry, or move it out of the list. No `hidden` field is added (kickoff §8.2 defines the fields) |
| **When a module is built** | Its status changes to `available`; its `permission` becomes the module's new key (for example `campaigns.view`, seeded by a migration); and a real route replaces the catch-all for that path |

## 6. Checks (run in Slice E)

Automated tests will check that:
- keys and paths are unique, and paths start with `/`;
- every `group` is in `MODULE_GROUPS`, and every `permission` is a seeded key (the type system enforces this as well);
- every entry has a navigation item and a working route, and every `available` entry has a real page;
- adding, renaming or removing an entry in a test copy of the registry changes the navigation with no other code change;
- placeholder pages require sign-in and show no data;
- admin entries are hidden from users without the permission, and their pages refuse those users.

## 7. Questions for review

Recorded in [open-decisions.md](../decisions/open-decisions.md): R1 = OD-41, R2 = part of OD-5, R3 = OD-42, R4 = OD-43.

| # | Question | Interim choice |
|---|---|---|
| R1 | **Settings & Lists** sits under Administration, but kickoff §8.2 gives placeholders `permission: null`. That means every user sees an Administration group containing just this placeholder. Kickoff §8.5 says the admin area should be "permission-protected". Should this one entry be hidden from non-admins? No `settings.*` key exists yet, and adding one would be a future-module permission | **Settled 2026-12-17 (OD-45):** the page is built and needs `settings.view`, so it is hidden from users without it |
| R2 | Should "coming soon" modules be visible to every role, or only to the roles that will use them? This is part of OD-5 (which roles see which modules) | Visible to everyone (`null`), as kickoff §8.2 says |
| R3 | Icon set: Lucide (`lucide-react`), which is free, widely used with Tailwind, and has every icon above. The icon names will be checked when the project is set up | Lucide |
| R4 | Home address: `/home`, with `/` redirecting to it, or Home at `/` | `/home` (matches the `home/` folder in kickoff §3.1); `/` redirects |
