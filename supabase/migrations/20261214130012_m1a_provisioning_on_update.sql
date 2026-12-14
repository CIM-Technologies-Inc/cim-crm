-- Migration 12 (forward fix to migrations 8 and 11): set up new accounts on the UPDATE that
-- carries the provisioning data, not on the INSERT.
--
-- Why: when the Auth Admin API creates a user (POST /admin/users), Supabase Auth first
-- INSERTs the row with only {provider, providers} in raw_app_meta_data, then, in the same
-- transaction, UPDATEs raw_app_meta_data to add the caller's app_metadata (supabase/auth,
-- internal/api/admin.go: tx.Create(user), then user.UpdateAppMetaData). The before-insert
-- check from migrations 8 and 11 therefore never saw moms_provisioning and refused every
-- account, including the first Administrator.
--
-- New design (ERD D6), same rules as before:
--   1. INSERT: allowed. A deferred constraint trigger runs when the transaction commits and
--      refuses it unless the account by then has a MOMS profile. So an account created any
--      other way (public sign-up, invite, social sign-in) is still refused and nothing is
--      saved.
--   2. The UPDATE that adds moms_provisioning (only for an account with no profile yet):
--      same checks as before, then the data is removed from raw_app_meta_data, and the
--      profile, current role and user.created audit row are created.
-- Adding moms_provisioning to an account that already has a profile is refused.

drop trigger if exists moms_before_user_insert on auth.users;
drop trigger if exists moms_after_user_insert on auth.users;
drop function if exists private.handle_auth_user_before_insert();
drop function if exists private.handle_auth_user_created();


-- ---------------------------------------------------------------------------------------
-- 1. Every account must be set up before its transaction commits
-- ---------------------------------------------------------------------------------------
create or replace function private.require_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from auth.users where id = new.id)
     and not exists (select 1 from public.profiles where id = new.id) then
    raise exception 'Accounts can only be created by an Administrator'
      using errcode = 'insufficient_privilege';
  end if;
  return null;
end;
$$;

create constraint trigger moms_require_profile
  after insert on auth.users
  deferrable initially deferred
  for each row execute function private.require_auth_user_profile();


-- ---------------------------------------------------------------------------------------
-- 2. Set up the account from moms_provisioning
-- ---------------------------------------------------------------------------------------
create or replace function private.handle_auth_user_provisioning()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prov      jsonb := new.raw_app_meta_data -> 'moms_provisioning';
  v_actor_id  uuid;
  v_role_id   uuid;
  v_role_key  text;
  v_role_name text;
  v_name      text;
begin
  if exists (select 1 from public.profiles where id = new.id) then
    raise exception 'This account is already set up' using errcode = 'insufficient_privilege';
  end if;

  if v_prov is null or jsonb_typeof(v_prov) <> 'object' then
    raise exception 'Accounts can only be created by an Administrator'
      using errcode = 'insufficient_privilege';
  end if;

  v_actor_id := nullif(v_prov ->> 'actor_id', '')::uuid;
  v_role_id  := nullif(v_prov ->> 'role_id', '')::uuid;
  v_role_key := nullif(v_prov ->> 'role_key', '');
  v_name     := btrim(v_prov ->> 'display_name');

  if (v_role_id is null) = (v_role_key is null) then
    raise exception 'Give either role_id or role_key' using errcode = 'invalid_parameter_value';
  end if;

  if v_role_id is null then
    select id into v_role_id from public.roles where key = v_role_key and is_active;
  elsif not exists (select 1 from public.roles where id = v_role_id and is_active) then
    v_role_id := null;
  end if;

  if v_role_id is null then
    raise exception 'A valid, active role is required' using errcode = 'invalid_parameter_value';
  end if;

  if v_actor_id is null then
    -- Bootstrap: only the very first account, and only with a role that can assign roles.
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

  -- Never keep the provisioning data on the account (it would appear in tokens).
  new.raw_app_meta_data := new.raw_app_meta_data - 'moms_provisioning';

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

  return new;
end;
$$;

create trigger moms_before_user_update
  before update on auth.users
  for each row
  when (new.raw_app_meta_data ? 'moms_provisioning')
  execute function private.handle_auth_user_provisioning();

revoke all on function private.require_auth_user_profile() from public, anon, authenticated;
revoke all on function private.handle_auth_user_provisioning() from public, anon, authenticated;
