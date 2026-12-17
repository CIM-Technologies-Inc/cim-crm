// Shared setup for the database tests (run with `pnpm test`).
//
// Each test file gets its own throwaway PostgreSQL database in memory (PGlite): nothing
// touches the Supabase test or live projects, and no real data is used. The database gets a
// small stand-in for the parts of Supabase the migrations rely on (the anon, authenticated,
// service_role and supabase_auth_admin roles, auth.users, auth.sessions, auth.uid() and
// auth.jwt()), then the repo's migrations are applied in order.
//
// A test acts as a signed-in user by switching to the `authenticated` role and setting the
// JWT claims that auth.uid() and auth.jwt() read, as Supabase does for API requests.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PGlite } from "@electric-sql/pglite";

export const MIGRATIONS_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "migrations",
);

const SUPABASE_STAND_IN = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin;
  create role supabase_auth_admin nologin;

  create schema auth;
  create table auth.users (
    id                 uuid primary key default gen_random_uuid(),
    email              text,
    encrypted_password text,
    raw_app_meta_data  jsonb default '{}'::jsonb,
    raw_user_meta_data jsonb default '{}'::jsonb,
    email_confirmed_at timestamptz,
    recovery_sent_at   timestamptz,
    last_sign_in_at    timestamptz
  );
  create table auth.sessions (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid not null,
    created_at timestamptz not null default clock_timestamp()
  );
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;

  grant usage on schema auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  grant execute on function auth.jwt() to anon, authenticated, service_role;

  -- Supabase grants these on public by default; reproduce them so the migrations' revokes
  -- are really tested.
  grant usage on schema public to anon, authenticated, service_role, supabase_auth_admin;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

/** All migration files, in the order Supabase applies them. */
export function migrationFiles() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

/**
 * A fresh database with the migrations applied. `until` (a migration's 14-digit version)
 * stops after that migration, for tests written against an earlier layer of the schema.
 */
export async function createTestDb({ until } = {}) {
  const db = new PGlite();
  await db.exec(SUPABASE_STAND_IN);
  const files = migrationFiles().filter((f) => !until || f.slice(0, 14) <= until);
  for (const f of files) {
    try {
      await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8"));
    } catch (e) {
      throw new Error(`Migration ${f} failed: ${e.message}`);
    }
  }
  return { db, files, dir: MIGRATIONS_DIR };
}

/**
 * Records one named check as a subtest, so the test report lists every rule by name.
 * Usage inside test(..., async (t) => { const ok = checker(t); await ok("name", cond); }).
 */
export function checker(t) {
  return (name, condition, detail = "") =>
    t.test(name, () => {
      if (!condition) {
        throw new Error(
          typeof detail === "string" ? detail || "check failed" : JSON.stringify(detail),
        );
      }
    });
}
