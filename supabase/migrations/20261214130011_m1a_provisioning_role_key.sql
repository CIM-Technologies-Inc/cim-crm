-- Migration 11 (forward fix to migration 8): account creation also accepts a role KEY.
-- The bootstrap script uses only the Auth Admin API (secret key), which has no table
-- access (migration 7), so it cannot look up a role's id. moms_provisioning may now give
-- role_key (for example 'administrator') instead of role_id. Exactly one of the two must be
-- given. The resolved role_id is kept for the after-insert trigger. Nothing else changes.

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
  v_role_key     text;
begin
  if v_prov is null or jsonb_typeof(v_prov) <> 'object' then
    raise exception 'Accounts can only be created by an Administrator'
      using errcode = 'insufficient_privilege';
  end if;

  v_actor_id := nullif(v_prov ->> 'actor_id', '')::uuid;
  v_role_id  := nullif(v_prov ->> 'role_id', '')::uuid;
  v_role_key := nullif(v_prov ->> 'role_key', '');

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

  v_prov := (v_prov - 'role_key') || jsonb_build_object('role_id', v_role_id);
  perform set_config('moms.provisioning', v_prov::text, true);
  new.raw_app_meta_data := new.raw_app_meta_data - 'moms_provisioning';
  return new;
end;
$$;

revoke all on function private.handle_auth_user_before_insert() from public, anon, authenticated;
