-- Migration 7: Row Level Security policies (read access only).
-- See docs/database/data-dictionary.md §9 and docs/database/erd.md (D9).
-- Clients never write these tables directly; writes go through triggers and RPCs.
-- Every policy requires current_user_can_act() (directly or through has_permission()),
-- EXCEPT reading one's own profile, which the "Set your password" page needs.
-- Functions are wrapped in (select ...) so Postgres evaluates them once per query.

-- profiles ------------------------------------------------------------------------------
create policy "profiles: read own"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "profiles: read all with users.view"
  on public.profiles for select to authenticated
  using ((select public.has_permission('users.view')));

-- roles ---------------------------------------------------------------------------------
-- Readable with roles.view, or users.view (the user list shows role names), or the
-- caller's own current role.
create policy "roles: read with roles.view or users.view"
  on public.roles for select to authenticated
  using (
    (select public.has_permission('roles.view'))
    or (select public.has_permission('users.view'))
  );

create policy "roles: read own current role"
  on public.roles for select to authenticated
  using (
    (select public.current_user_can_act())
    and exists (
      select 1 from public.user_roles ur
      where ur.role_id = roles.id
        and ur.user_id = (select auth.uid())
        and ur.revoked_at is null
    )
  );

-- permissions, role_permissions ---------------------------------------------------------
-- The full matrix needs roles.view. A user's own keys come from my_permissions().
create policy "permissions: read with roles.view"
  on public.permissions for select to authenticated
  using ((select public.has_permission('roles.view')));

create policy "role_permissions: read with roles.view"
  on public.role_permissions for select to authenticated
  using ((select public.has_permission('roles.view')));

-- user_roles ----------------------------------------------------------------------------
create policy "user_roles: read own"
  on public.user_roles for select to authenticated
  using (
    user_id = (select auth.uid())
    and (select public.current_user_can_act())
  );

create policy "user_roles: read all with users.view or roles.view"
  on public.user_roles for select to authenticated
  using (
    (select public.has_permission('users.view'))
    or (select public.has_permission('roles.view'))
  );

-- audit_logs ----------------------------------------------------------------------------
create policy "audit_logs: read with audit_logs.view"
  on public.audit_logs for select to authenticated
  using ((select public.has_permission('audit_logs.view')));


-- The secret key (service_role) is used only for the Auth Admin API, never for table reads
-- or writes (data dictionary §9). Some Supabase projects grant service_role full table
-- access by default and some do not; revoke it so test and live behave the same.
revoke all on table
  public.profiles, public.roles, public.permissions, public.role_permissions,
  public.user_roles, public.audit_logs
  from service_role;
