# M1A Permission Matrix (DRAFT, for review)

| | |
|---|---|
| Status | **Approved by the team on 2026-12-14** (kickoff §13 review gate). Only the Administrator's permissions are confirmed; the ❓ cells stay open (OD-5, Proposal DP-15) |
| Sources | Kickoff (2026-12-14) §2.2, §6, §7.4, §9; Proposal §13.1 (background) |
| Rule | Code checks **permission keys only**, never role keys or names. This matrix is data (`role_permissions` seed) and can change without code changes |
| v2 change | `users.invite` → `users.create`; temporary-password reset added under `users.update` (OD-25) |

## 1. Permissions and what each one allows

| Key | Allows | Screen |
|---|---|---|
| `users.view` | See the user list and user details (role, status, "Password not yet changed", last sign-in) | Administration › Users |
| `users.create` | Create an account with email, display name, role and a temporary password (shown once) | Users › Create user |
| `users.update` | Edit another user's display name; **set a new temporary password** for another user (proposed, OD-25) | User detail |
| `users.deactivate` | Deactivate **and reactivate** a user (proposed pairing, OD-18) | User detail |
| `roles.view` | See roles and which permissions each role grants | Administration › Roles & Permissions (view only) |
| `roles.assign` | Change another user's role (choosing the role when creating a user is covered by `users.create`; see OD-19) | User detail |
| `audit_logs.view` | See the change history for users and access | Administration › Change History; history tab on User detail |

**Baseline for every active user, with no permission needed:** sign in and out, set own password (forced first change), reset own password by email, read own profile, own role and own permission list.
**While `must_change_password` is true:** only the "Set your password" page, reading their own profile, and sign-out. Everything else is refused by the database (ERD D9).

## 2. Matrix

✅ = seeded in M1A · ❌ = not seeded · ❓ = no source gives this role this permission; open for decision (DP-15 / OD-5)

| Permission | Administrator | Marketing Manager | Marketing Staff | Sales Manager | Sales Representative | Management |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `users.view` | ✅ | ❌ ❓ | ❌ | ❌ ❓ | ❌ | ❌ ❓ |
| `users.create` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `users.update` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `users.deactivate` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `roles.view` | ✅ | ❌ ❓ | ❌ | ❌ ❓ | ❌ | ❌ ❓ |
| `roles.assign` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `audit_logs.view` | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ ❓ |

- **Administrator: confirmed** by kickoff §2.2 ("Seed full permissions for the Administrator only") and Proposal §13.1.
- **The other five roles get nothing for now** until the team approves otherwise (kickoff §2.2). They exist, are active, and can be assigned. Tests with a test account for each role confirm that the five roles get **no** admin access: admin pages are hidden from them and refused (kickoff §9).
- The ❓ cells are **questions, not proposals.** Nothing in the source documents grants them.
- The updated proposal gives the Marketing Manager rights over **workflows and approval rules** "within the limits set by the Administrator" (DP-33) and lets Marketing Staff **export their own leads** (DP-15). Those permissions are added with their modules and are **not** seeded now (kickoff §2.2).

### Where the application checks permissions

- **Pages:** each admin page calls `can(<key>)` on the server (`src/lib/authorization/server.ts`). Without the permission it shows "You don't have access to this page" (`NoAccess`), whatever the URL. Users: `users.view`; Roles & Permissions: `roles.view`; Change History: `audit_logs.view`.
- **Actions:** Server Functions call `requirePermission(<key>)` before doing anything.
- **Menu:** items without the permission are hidden. This is convenience only, not a control.
- **Database:** RLS and the RPCs check the same keys again (section 3), so a missed check in the app still cannot expose data.

## 3. Protection rules (enforced in database functions, not only in the UI)

| Rule | Source | How it is enforced |
|---|---|---|
| A user cannot change their own role | Kickoff §6.2 | `assign_user_role` rejects `user_id = auth.uid()` |
| A user cannot grant themselves permissions | Kickoff §6.2 | No client write access to `role_permissions`/`user_roles` |
| The last active Administrator cannot be removed or deactivated | Kickoff §6.2 | `assert_admin_remains()`: at least one active user still holds `roles.assign` (ERD D5, **OD-13**) |
| System roles and their permissions are read-only | Kickoff §6.2 | No screen or RPC edits `role_permissions`; migration only (OD-2) |
| Only authorised administrators create users or reset temporary passwords | Kickoff §6.3 | Server `can()` check **and** re-check in the `auth.users` provisioning trigger / `begin_temporary_password_reset` |
| A user cannot clear their own `must_change_password` | Kickoff §6.3 | No client `UPDATE` on `profiles`; only a real password change in Auth clears it (ERD D8) |
| A user with a temporary password cannot use the system | Kickoff §7.1, §9 | `current_user_can_act()` in every policy/RPC + proxy redirect |
| Deactivated users cannot sign in or use anything | Kickoff §9 | Auth ban + `current_user_can_act()` |
| A temporary password left unchanged for 24 hours can no longer be used; Forgot password still works | **Decided** 2026-12-14 (OD-12) | Custom access token hook refuses the session; proxy ends open sessions (ERD D16). The Administrator issues a new temporary password |
| A user cannot deactivate themselves | **Proposed** (OD-16) | `deactivate_user` rejects self |
| An Administrator cannot reset their own temporary password (uses Forgot password instead) | **Proposed** (OD-26) | `begin_temporary_password_reset` rejects self |
| A retired role cannot be newly assigned and grants nothing | **Proposed** | `has_permission` ignores inactive roles; RPCs reject them |
| When delegated, an actor can only assign roles whose permissions they hold themselves | **Not in M1A** (OD-19) | Not needed while only the Administrator holds `users.create` / `roles.assign` |
