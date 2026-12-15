# CIM CRM (Marketing Operations Management System)

The central platform for the Marketing department: planning, campaigns, online forms, inquiries and leads, follow-up, handoff to Sales (Vtiger), expenses, and reports.

**Current phase (M1A):** the base system (sign-in, users, roles, permissions, User Management, Change History) and the application shell with "coming soon" pages for future modules. What is built now is defined by [docs/reference/Claude_Code_Kickoff_M1A_User_Management.md](docs/reference/Claude_Code_Kickoff_M1A_User_Management.md).

## Stack

Next.js (App Router) · React · TypeScript · Tailwind CSS · Supabase (PostgreSQL, Auth, Row Level Security) · Vercel. Package manager: **pnpm**.

## Local setup

Requirements: Node.js 24 and pnpm 10.

```bash
pnpm install
cp .env.example .env.local   # then fill in the values for the test Supabase project
pnpm dev                     # http://localhost:3000
```

Use **test data only** until the Data Protection Officer approves the data location (OD-9). Never put the Supabase secret key in browser code or in a `NEXT_PUBLIC_` variable.

Supabase local development (CLI, migrations, policy tests) is added in the next setup step.

## Scripts

| Command                             | What it does                               |
| ----------------------------------- | ------------------------------------------ |
| `pnpm dev`                          | Development server                         |
| `pnpm build`                        | Production build                           |
| `pnpm lint`                         | ESLint                                     |
| `pnpm typecheck`                    | TypeScript check                           |
| `pnpm format` / `pnpm format:check` | Prettier write / check                     |
| `pnpm check`                        | Lint, type check and format check together |

## Structure

```text
src/app/          routes (App Router)
docs/
  architecture/   implementation plan, module registry
  database/       ERDs, data dictionary, permission matrix, migration plan
  decisions/      open decisions
  reference/      kickoff, proposal, prototype image (inputs, not edited)
```

The full planned structure is in [docs/architecture/m1a-implementation-plan.md](docs/architecture/m1a-implementation-plan.md) §3. Folders are added when their slice needs them.

## Design documents

- [Base-system ERD](docs/database/erd.md) and [whole-system draft ERD](docs/database/erd-draft-full-system.md)
- [Data dictionary](docs/database/data-dictionary.md)
- [Permission matrix](docs/database/permission-matrix.md)
- [Migration plan](docs/database/migration-plan.md)
- [Module registry](docs/architecture/module-registry.md)
- [Open decisions](docs/decisions/open-decisions.md)

## Source control

Local git repository for now (OD-24). A GitHub remote is added when the repository is created. Line endings are stored as LF (`.gitattributes`).
