-- Migration 1: shared helpers for the base system (M1A).
-- See docs/database/migration-plan.md §1.

-- Internal-only functions live in the "private" schema. It is not exposed by the Supabase
-- Data API (only "public" and "graphql_public" are), and client roles get no access to it.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

comment on schema private is
  'Internal helper functions for CIM CRM. Not exposed by the Data API; not callable by clients.';

-- Keeps updated_at current on every UPDATE.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public, anon, authenticated;
