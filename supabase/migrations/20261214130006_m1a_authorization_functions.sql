-- Migration 6: authorization functions.
-- See docs/database/erd.md (D5, D9, D16) and docs/database/data-dictionary.md §8.
-- Code and policies check PERMISSION KEYS only, never role names (kickoff §6.1).


-- ---------------------------------------------------------------------------------------
-- Internal (private schema, not callable by clients)
-- ---------------------------------------------------------------------------------------

-- Does this user currently hold this permission? True only if the user is active, has
-- changed their temporary password, and their current role is active and grants the key.
create or replace function private.user_has_permission(p_user uuid, p_key text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.user_roles ur       on ur.user_id = p.id and ur.revoked_at is null
    join public.roles r             on r.id = ur.role_id and r.is_active
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions pm      on pm.id = rp.permission_id
    where p.id = p_user
      and p.status = 'active'
      and not p.must_change_password
      and pm.key = p_key
  );
$$;

-- The single source of the temporary-password lifetime (OD-12, ERD D16).
-- When the Settings module exists, only this function body changes, to read Settings.
create or replace function private.temporary_password_lifetime()
returns interval
language sql
stable
set search_path = ''
as $$
  select interval '24 hours';
$$;

-- True when the user still has a temporary password and it is older than the lifetime.
create or replace function private.temporary_password_expired(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select p.must_change_password
            and p.temp_password_set_at + private.temporary_password_lifetime() < now()
     from public.profiles p
     where p.id = p_user),
    false
  );
$$;

-- Last-administrator rule (ERD D5, OD-13): at least one active user must hold roles.assign
-- through a current, active role. A user who has not yet changed a temporary password still
-- counts, so a newly created Administrator can take over.
-- Call it AFTER making a change, inside the same transaction. The advisory lock makes
-- concurrent changes wait, and the check then reads their committed result, so two
-- simultaneous changes cannot both remove the last Administrator.
create or replace function private.assert_admin_remains()
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtext('moms.assert_admin_remains'));

  if not exists (
    select 1
    from public.profiles p
    join public.user_roles ur       on ur.user_id = p.id and ur.revoked_at is null
    join public.roles r             on r.id = ur.role_id and r.is_active
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions pm      on pm.id = rp.permission_id
    where p.status = 'active'
      and pm.key = 'roles.assign'
  ) then
    raise exception 'This change would leave no active Administrator'
      using errcode = 'check_violation',
            hint = 'At least one active user must keep a role that can assign roles.';
  end if;
end;
$$;

revoke all on function private.user_has_permission(uuid, text) from public, anon, authenticated;
revoke all on function private.temporary_password_lifetime() from public, anon, authenticated;
revoke all on function private.temporary_password_expired(uuid) from public, anon, authenticated;
revoke all on function private.assert_admin_remains() from public, anon, authenticated;


-- ---------------------------------------------------------------------------------------
-- Public (used by RLS policies and callable by signed-in users; each only reveals facts
-- about the caller)
-- ---------------------------------------------------------------------------------------

-- The caller is active and has changed their temporary password (ERD D9).
create or replace function public.current_user_can_act()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.status = 'active'
      and not p.must_change_password
  );
$$;

-- The caller holds this permission (includes current_user_can_act()).
create or replace function public.has_permission(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.user_has_permission((select auth.uid()), p_key);
$$;

-- The caller's permission keys, for showing or hiding UI. Not a security boundary.
create or replace function public.my_permissions()
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select distinct pm.key
  from public.user_roles ur
  join public.roles r             on r.id = ur.role_id and r.is_active
  join public.role_permissions rp on rp.role_id = r.id
  join public.permissions pm      on pm.id = rp.permission_id
  where ur.user_id = (select auth.uid())
    and ur.revoked_at is null
    and public.current_user_can_act()
  order by pm.key;
$$;

-- The caller's own account state, used by the proxy to send the user to "Set your password"
-- or end the session. Works for a user who still has a temporary password.
create or replace function public.my_account_state()
returns table (status text, must_change_password boolean, temp_password_expired boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select p.status,
         p.must_change_password,
         private.temporary_password_expired(p.id)
  from public.profiles p
  where p.id = (select auth.uid());
$$;

revoke all on function public.current_user_can_act() from public, anon;
revoke all on function public.has_permission(text) from public, anon;
revoke all on function public.my_permissions() from public, anon;
revoke all on function public.my_account_state() from public, anon;

grant execute on function public.current_user_can_act() to authenticated;
grant execute on function public.has_permission(text) to authenticated;
grant execute on function public.my_permissions() to authenticated;
grant execute on function public.my_account_state() to authenticated;
