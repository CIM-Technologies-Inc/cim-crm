-- Migration 8: triggers on auth.users and the custom access token hook.
-- See docs/database/erd.md (D6, D7, D8, D16) and docs/database/data-dictionary.md §7.1, §8.
-- Supabase Auth owns auth.users; MOMS only reacts to its inserts and updates.
-- The hook must also be TURNED ON in the dashboard: Authentication > Hooks >
-- Customize Access Token (JWT) Claims > public.custom_access_token_hook (deployment checklist).


-- ---------------------------------------------------------------------------------------
-- Account creation (ERD D6, D7)
-- ---------------------------------------------------------------------------------------
-- The server calls the Auth Admin API createUser with
--   app_metadata.moms_provisioning = {actor_id, display_name, role_id, request_id}.
-- BEFORE INSERT: validate, then remove moms_provisioning from app_metadata (so it never
-- appears in tokens) and keep it for this transaction only.
-- AFTER INSERT: create the profile, the role assignment and the audit row.
-- Any error aborts the whole insert, so no half-created account can exist.

create or replace function private.handle_auth_user_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prov         jsonb := new.raw_app_meta_data -> 'moms_provisioning';
  v_actor_id     uuid;
  v_role_id      uuid;
  v_display_name text;
begin
  if v_prov is null or jsonb_typeof(v_prov) <> 'object' then
    raise exception 'Accounts can only be created by an Administrator'
      using errcode = 'insufficient_privilege';
  end if;

  v_actor_id     := nullif(v_prov ->> 'actor_id', '')::uuid;
  v_role_id      := nullif(v_prov ->> 'role_id', '')::uuid;
  v_display_name := btrim(coalesce(v_prov ->> 'display_name', ''));

  if v_role_id is null
     or not exists (select 1 from public.roles where id = v_role_id and is_active) then
    raise exception 'A valid, active role is required' using errcode = 'invalid_parameter_value';
  end if;

  if v_actor_id is null then
    -- Bootstrap: allowed only while there are no profiles at all, and only for a role that
    -- can assign roles (the first Administrator).
    if exists (select 1 from public.profiles) then
      raise exception 'Accounts can only be created by an Administrator'
        using errcode = 'insufficient_privilege';
    end if;
    if not exists (
      select 1 from public.role_permissions rp
      join public.permissions pm on pm.id = rp.permission_id
      where rp.role_id = v_role_id and pm.key = 'roles.assign'
    ) then
      raise exception 'The first account must have a role that can assign roles'
        using errcode = 'invalid_parameter_value';
    end if;
  elsif not private.user_has_permission(v_actor_id, 'users.create') then
    raise exception 'Not allowed to create accounts' using errcode = 'insufficient_privilege';
  end if;

  perform set_config('moms.provisioning', v_prov::text, true);
  new.raw_app_meta_data := new.raw_app_meta_data - 'moms_provisioning';
  return new;
end;
$$;

create or replace function private.handle_auth_user_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prov      jsonb := nullif(current_setting('moms.provisioning', true), '')::jsonb;
  v_actor_id  uuid;
  v_role_id   uuid;
  v_role_name text;
  v_name      text;
begin
  if v_prov is null then
    raise exception 'Missing provisioning data' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('moms.provisioning', '', true);

  v_actor_id := nullif(v_prov ->> 'actor_id', '')::uuid;
  v_role_id  := (v_prov ->> 'role_id')::uuid;
  v_name     := btrim(v_prov ->> 'display_name');
  select name into v_role_name from public.roles where id = v_role_id;

  insert into public.profiles
    (id, email, display_name, must_change_password, temp_password_set_at, created_by, updated_by)
  values
    (new.id, lower(new.email), v_name, true, now(), v_actor_id, v_actor_id);

  insert into public.user_roles (user_id, role_id, assigned_by)
  values (new.id, v_role_id, v_actor_id);

  perform private.write_audit(
    case when v_actor_id is null then 'system' else 'user' end,
    v_actor_id,
    'user.created',
    'user',
    new.id,
    'User account created',
    jsonb_build_object(
      'display_name', jsonb_build_object('from', null, 'to', v_name),
      'role',         jsonb_build_object('from', null, 'to', v_role_name),
      'status',       jsonb_build_object('from', null, 'to', 'active')
    ),
    case when v_actor_id is null then jsonb_build_object('bootstrap', true) end,
    left(v_prov ->> 'request_id', 100)
  );
  return null;
end;
$$;

create trigger moms_before_user_insert
  before insert on auth.users
  for each row execute function private.handle_auth_user_before_insert();

create trigger moms_after_user_insert
  after insert on auth.users
  for each row execute function private.handle_auth_user_created();


-- ---------------------------------------------------------------------------------------
-- Account updates (ERD D8, D16): email sync, password changes, recovery emails
-- ---------------------------------------------------------------------------------------
create or replace function private.handle_auth_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_profile public.profiles;
  v_admin_reset boolean;
begin
  select * into v_profile from public.profiles where id = new.id;
  if not found then
    return null;
  end if;

  -- Email changed in Auth: keep the lowercase copy in step. No email values are audited.
  if lower(new.email) is distinct from lower(old.email) and new.email is not null then
    update public.profiles set email = lower(new.email) where id = new.id;
    perform private.write_audit('system', null, 'user.email_changed', 'user', new.id,
                                'Sign-in email changed');
  end if;

  -- Password changed.
  if new.encrypted_password is distinct from old.encrypted_password then
    v_admin_reset := v_profile.pending_temp_password_by is not null
                     and v_profile.pending_temp_password_at > now() - interval '5 minutes';

    if v_admin_reset then
      -- An Administrator set a new temporary password.
      update public.profiles
         set must_change_password     = true,
             temp_password_set_at     = now(),
             pending_temp_password_by = null,
             pending_temp_password_at = null,
             updated_by               = v_profile.pending_temp_password_by
       where id = new.id;
      perform private.write_audit('user', v_profile.pending_temp_password_by,
        'user.temporary_password_reset', 'user', new.id, 'Temporary password reset',
        jsonb_build_object('must_change_password',
          jsonb_build_object('from', v_profile.must_change_password, 'to', true)));
    else
      -- The user set their own password (first change, or a forgot-password reset).
      update public.profiles
         set must_change_password     = false,
             temp_password_set_at     = null,
             password_changed_at      = now(),
             pending_temp_password_by = null,
             pending_temp_password_at = null
       where id = new.id;
      perform private.write_audit('user', new.id, 'user.password_changed', 'user', new.id,
        case when v_profile.must_change_password
             then 'Temporary password changed by the user'
             else 'Password changed by the user' end,
        null,
        jsonb_build_object('was_temporary', v_profile.must_change_password));
    end if;
  end if;

  -- Supabase Auth sent a password recovery email.
  if new.recovery_sent_at is distinct from old.recovery_sent_at
     and new.recovery_sent_at is not null then
    perform private.write_audit('system', null, 'auth.password_reset_requested', 'user', new.id,
                                'Password reset email sent');
  end if;

  return null;
end;
$$;

create trigger moms_after_user_update
  after update on auth.users
  for each row execute function private.handle_auth_user_updated();

revoke all on function private.handle_auth_user_before_insert() from public, anon, authenticated;
revoke all on function private.handle_auth_user_created() from public, anon, authenticated;
revoke all on function private.handle_auth_user_updated() from public, anon, authenticated;


-- ---------------------------------------------------------------------------------------
-- Custom access token hook (ERD D16)
-- ---------------------------------------------------------------------------------------
-- Runs every time Supabase Auth issues or refreshes a session. Refuses the session when:
--   * the account has no MOMS profile, or is deactivated (in addition to the Auth ban);
--   * the temporary password has expired and the sign-in method is a password or a
--     token refresh. A recovery (Forgot password) sign-in is allowed, so the user can still
--     choose their own password.
-- Otherwise the claims are returned unchanged.
create or replace function public.custom_access_token_hook(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (event ->> 'user_id')::uuid;
  v_method  text := event ->> 'authentication_method';
  v_status  text;
begin
  select status into v_status from public.profiles where id = v_user_id;

  if v_status is null then
    return jsonb_build_object('error',
      jsonb_build_object('http_code', 403, 'message', 'account_not_provisioned'));
  end if;

  if v_status = 'deactivated' then
    return jsonb_build_object('error',
      jsonb_build_object('http_code', 403, 'message', 'account_deactivated'));
  end if;

  if v_method in ('password', 'token_refresh')
     and private.temporary_password_expired(v_user_id) then
    return jsonb_build_object('error',
      jsonb_build_object('http_code', 403, 'message', 'temporary_password_expired'));
  end if;

  return event;
end;
$$;

comment on function public.custom_access_token_hook(jsonb) is
  'Supabase Auth custom access token hook (ERD D16). Callable only by supabase_auth_admin.';

revoke all on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
