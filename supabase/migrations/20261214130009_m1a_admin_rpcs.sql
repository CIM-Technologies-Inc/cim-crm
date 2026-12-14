-- Migration 9: Administrator actions (RPCs).
-- See docs/database/erd.md (D5, D8, D10) and docs/database/data-dictionary.md §8.
-- Each function checks the permission, applies the protection rules, changes the data and
-- writes the audit row in ONE transaction (kickoff §5.3). Clients have no direct write access.
-- Auth-side steps (ban/unban, setting a temporary password) are done by the server with the
-- Auth Admin API around these calls; see each function's comment.


-- Shared guard: caller holds the permission. Raises if not.
create or replace function private.require_permission(p_key text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null or not private.user_has_permission(v_actor, p_key) then
    raise exception 'Not allowed: % is required', p_key using errcode = 'insufficient_privilege';
  end if;
  return v_actor;
end;
$$;

revoke all on function private.require_permission(text) from public, anon, authenticated;


-- Change a user's role (roles.assign).
create or replace function public.assign_user_role(
  p_user_id uuid, p_role_id uuid, p_request_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := private.require_permission('roles.assign');
  v_current  public.user_roles;
  v_from_key text;
  v_to       public.roles;
begin
  if p_user_id = v_actor then
    raise exception 'You cannot change your own role' using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from public.profiles where id = p_user_id and status = 'active') then
    raise exception 'The user does not exist or is deactivated' using errcode = 'no_data_found';
  end if;

  select * into v_to from public.roles where id = p_role_id and is_active;
  if not found then
    raise exception 'The role does not exist or is retired' using errcode = 'invalid_parameter_value';
  end if;

  select * into v_current from public.user_roles
   where user_id = p_user_id and revoked_at is null
   for update;

  if found and v_current.role_id = p_role_id then
    raise exception 'The user already has this role' using errcode = 'invalid_parameter_value';
  end if;

  if found then
    select key into v_from_key from public.roles where id = v_current.role_id;
    update public.user_roles set revoked_at = now(), revoked_by = v_actor where id = v_current.id;
  end if;

  insert into public.user_roles (user_id, role_id, assigned_by)
  values (p_user_id, p_role_id, v_actor);

  perform private.assert_admin_remains();

  perform private.write_audit('user', v_actor, 'user.role_changed', 'user', p_user_id,
    'Role changed', jsonb_build_object('role', jsonb_build_object('from', v_from_key, 'to', v_to.key)),
    null, left(p_request_id, 100));
end;
$$;


-- Deactivate a user (users.deactivate). The server then bans the user in Auth.
-- Even before the ban, the user can do nothing: RLS, RPCs and the access token hook refuse.
create or replace function public.deactivate_user(p_user_id uuid, p_request_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('users.deactivate');
begin
  if p_user_id = v_actor then
    raise exception 'You cannot deactivate your own account' using errcode = 'insufficient_privilege';
  end if;

  update public.profiles
     set status = 'deactivated', deactivated_at = now(), deactivated_by = v_actor,
         updated_by = v_actor
   where id = p_user_id and status = 'active';
  if not found then
    raise exception 'The user does not exist or is already deactivated' using errcode = 'no_data_found';
  end if;

  perform private.assert_admin_remains();

  perform private.write_audit('user', v_actor, 'user.deactivated', 'user', p_user_id,
    'User deactivated', jsonb_build_object('status', jsonb_build_object('from', 'active', 'to', 'deactivated')),
    null, left(p_request_id, 100));
end;
$$;


-- Reactivate a user (users.deactivate covers reactivation, OD-18). The server then lifts
-- the Auth ban.
create or replace function public.reactivate_user(p_user_id uuid, p_request_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('users.deactivate');
begin
  update public.profiles
     set status = 'active', deactivated_at = null, deactivated_by = null, updated_by = v_actor
   where id = p_user_id and status = 'deactivated';
  if not found then
    raise exception 'The user does not exist or is not deactivated' using errcode = 'no_data_found';
  end if;

  perform private.write_audit('user', v_actor, 'user.reactivated', 'user', p_user_id,
    'User reactivated', jsonb_build_object('status', jsonb_build_object('from', 'deactivated', 'to', 'active')),
    null, left(p_request_id, 100));
end;
$$;


-- Change a user's display name (users.update).
create or replace function public.update_user_profile(
  p_user_id uuid, p_display_name text, p_request_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('users.update');
  v_old   text;
  v_new   text := btrim(coalesce(p_display_name, ''));
begin
  select display_name into v_old from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'The user does not exist' using errcode = 'no_data_found';
  end if;
  if v_new = v_old then
    return;
  end if;

  update public.profiles set display_name = v_new, updated_by = v_actor where id = p_user_id;

  perform private.write_audit('user', v_actor, 'user.profile_updated', 'user', p_user_id,
    'Display name changed', jsonb_build_object('display_name', jsonb_build_object('from', v_old, 'to', v_new)),
    null, left(p_request_id, 100));
end;
$$;


-- Start an Administrator reset of a temporary password (users.update, OD-25).
-- Flow on the server: 1) call this; 2) set the new password with the Auth Admin API;
-- 3) if step 2 fails, call cancel_temporary_password_reset. The auth.users update trigger
-- sees the marker, sets must_change_password and writes the audit row (ERD D8).
create or replace function public.begin_temporary_password_reset(
  p_user_id uuid, p_request_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('users.update');
begin
  if p_user_id = v_actor then
    raise exception 'Use Forgot password to reset your own password'
      using errcode = 'insufficient_privilege';
  end if;

  update public.profiles
     set pending_temp_password_by = v_actor, pending_temp_password_at = now()
   where id = p_user_id and status = 'active';
  if not found then
    raise exception 'The user does not exist or is deactivated' using errcode = 'no_data_found';
  end if;
end;
$$;

create or replace function public.cancel_temporary_password_reset(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('users.update');
begin
  update public.profiles
     set pending_temp_password_by = null, pending_temp_password_at = null
   where id = p_user_id and pending_temp_password_by = v_actor;
end;
$$;


-- Grants: only signed-in users may call these; each function checks the permission itself.
revoke all on function public.assign_user_role(uuid, uuid, text) from public, anon;
revoke all on function public.deactivate_user(uuid, text) from public, anon;
revoke all on function public.reactivate_user(uuid, text) from public, anon;
revoke all on function public.update_user_profile(uuid, text, text) from public, anon;
revoke all on function public.begin_temporary_password_reset(uuid, text) from public, anon;
revoke all on function public.cancel_temporary_password_reset(uuid) from public, anon;

grant execute on function public.assign_user_role(uuid, uuid, text) to authenticated;
grant execute on function public.deactivate_user(uuid, text) to authenticated;
grant execute on function public.reactivate_user(uuid, text) to authenticated;
grant execute on function public.update_user_profile(uuid, text, text) to authenticated;
grant execute on function public.begin_temporary_password_reset(uuid, text) to authenticated;
grant execute on function public.cancel_temporary_password_reset(uuid) to authenticated;
