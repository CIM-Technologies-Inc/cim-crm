-- Migration 21: the editable Roles & Permissions screen (OD-2, decided 2026-12-21).
--
-- An Administrator can add, rename, retire and restore roles and change what each role can
-- do. Nothing is deleted. Every change goes into the change history, and an earlier set of
-- permissions can be put back from it. No new tables: the history is audit_logs.
--   * permission   roles.update (Administrator only, product owner's decision 2026-12-21);
--   * permissions  gain a short label, so the change history can say "Added: View users";
--   * roles        names are unique (case ignored); roles added on screen have is_system false;
--   * functions    create_role, update_role, set_role_permissions, retire_role, restore_role,
--                  restore_role_permissions, list_role_history;
--   * history      'role.*' events, readable details, and a Roles filter in list_audit_logs.
-- Safeguards (ERD D20):
--   * nobody can change the permissions of their own current role, or retire it;
--   * every change keeps at least one active user who can assign roles (roles.assign) and
--     one who can edit roles (roles.update);
--   * a role still held by users cannot be retired;
--   * a permission change names the version it was based on (roles.updated_at), so a second
--     Administrator's save is refused instead of silently overwriting the first.


-- =======================================================================================
-- Reference data and table changes
-- =======================================================================================

alter table public.permissions add column if not exists label text;

insert into public.permissions (key, module, action, description) values
  ('roles.update', 'roles', 'update',
   'Add, rename, retire and restore roles, and change what each role can do.')
on conflict (key) do nothing;

update public.permissions p
set label = v.label
from (values
  ('users.view',       'View users'),
  ('users.create',     'Create users'),
  ('users.update',     'Edit users and reset temporary passwords'),
  ('users.deactivate', 'Deactivate and reactivate users'),
  ('roles.view',       'View roles and permissions'),
  ('roles.assign',     'Change a user''s role'),
  ('roles.update',     'Edit roles and their permissions'),
  ('audit_logs.view',  'View the change history'),
  ('settings.view',    'View settings and lists'),
  ('settings.update',  'Change and restore settings'),
  ('lists.update',     'Add, rename, retire and restore list items')
) as v (key, label)
where p.key = v.key and p.label is distinct from v.label;

-- Optional, so the earlier seed migrations stay safe to re-run; readers fall back to the
-- description. Every permission today has one, and each new permission should set it.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'permissions_label_length') then
    alter table public.permissions add constraint permissions_label_length
      check (label is null or char_length(btrim(label)) between 1 and 80);
  end if;
end
$$;

comment on column public.permissions.label is
  'Short name shown on screen and in the change history; the description is used when empty.';

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.key = 'administrator' and p.key = 'roles.update'
on conflict (role_id, permission_id) do nothing;

create unique index if not exists roles_name_lower_key on public.roles (lower(btrim(name)));

comment on table public.roles is
  'Roles. Retire with is_active = false; never delete. Changed only through the role '
  'functions (migration 21, OD-2); clients read them and cannot write directly.';
comment on column public.roles.is_system is
  'true = created by a migration; false = added on the Roles & Permissions screen. Both are editable.';
comment on table public.role_permissions is
  'Which permissions each role grants. Changed with set_role_permissions (OD-2).';


-- =======================================================================================
-- Helpers (not callable by clients)
-- =======================================================================================

-- The role's permission keys, sorted.
create or replace function private.role_permission_keys(p_role_id uuid)
returns text[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(pm.key order by pm.key), '{}')
  from public.role_permissions rp
  join public.permissions pm on pm.id = rp.permission_id
  where rp.role_id = p_role_id;
$$;

-- Refuses a change to the caller's own current role.
create or replace function private.assert_not_own_role(p_actor uuid, p_role_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.user_roles ur
              where ur.user_id = p_actor and ur.role_id = p_role_id and ur.revoked_at is null) then
    raise exception 'You cannot change your own role'
      using errcode = 'insufficient_privilege',
            hint = 'Another Administrator, on a different role, can make this change.';
  end if;
end;
$$;

-- After a change: someone active must still be able to assign roles and to edit roles.
create or replace function private.assert_role_admins_remain()
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform private.assert_admin_remains();
  if not exists (
    select 1
    from public.profiles p
    join public.user_roles ur       on ur.user_id = p.id and ur.revoked_at is null
    join public.roles r             on r.id = ur.role_id and r.is_active
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions pm      on pm.id = rp.permission_id
    where p.status = 'active'
      and pm.key = 'roles.update'
  ) then
    raise exception 'This change would leave nobody who can edit roles'
      using errcode = 'check_violation',
            hint = 'At least one active user must keep a role that can edit roles.';
  end if;
end;
$$;

-- Trims and checks a role name and description; the name must be free (case ignored).
create or replace function private.check_role(
  p_role_id uuid, inout p_name text, inout p_description text)
language plpgsql
stable
set search_path = ''
as $$
begin
  p_name := btrim(coalesce(p_name, ''));
  p_description := nullif(btrim(coalesce(p_description, '')), '');
  if char_length(p_name) not between 1 and 100 then
    raise exception 'Enter a name of 1 to 100 characters' using errcode = 'invalid_parameter_value';
  end if;
  if p_description is not null and char_length(p_description) > 300 then
    raise exception 'The description can be up to 300 characters'
      using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from public.roles r
              where lower(btrim(r.name)) = lower(p_name) and r.id is distinct from p_role_id) then
    raise exception 'There is already a role named %', p_name using errcode = 'unique_violation';
  end if;
end;
$$;

-- Sets a role's permissions to exactly p_keys and records the change. Returns false when
-- nothing changed. Used by set_role_permissions, restore_role_permissions and create_role.
create or replace function private.apply_role_permissions(
  p_actor uuid, p_role_id uuid, p_keys text[], p_action text, p_request_id text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_role    public.roles;
  v_from    text[];
  v_to      text[];
  v_unknown text;
begin
  select * into v_role from public.roles where id = p_role_id;
  select coalesce(array_agg(distinct k order by k), '{}') into v_to
    from unnest(coalesce(p_keys, '{}')) k;
  select k into v_unknown from unnest(v_to) k
   where not exists (select 1 from public.permissions pm where pm.key = k) limit 1;
  if v_unknown is not null then
    raise exception 'Unknown permission: %', v_unknown using errcode = 'invalid_parameter_value';
  end if;

  v_from := private.role_permission_keys(p_role_id);
  if v_from = v_to then
    return false;
  end if;

  delete from public.role_permissions rp
   using public.permissions pm
   where rp.role_id = p_role_id and pm.id = rp.permission_id and pm.key <> all (v_to);
  insert into public.role_permissions (role_id, permission_id, created_by)
  select p_role_id, pm.id, p_actor from public.permissions pm where pm.key = any (v_to)
  on conflict (role_id, permission_id) do nothing;

  -- A new version of the role, for the check on a second Administrator's save.
  update public.roles set updated_at = now() where id = p_role_id;

  perform private.assert_role_admins_remain();

  perform private.write_audit(
    'user', p_actor, p_action, 'role', p_role_id,
    case p_action when 'role.permissions_restored' then 'Role permissions restored: '
                  else 'Role permissions changed: ' end || v_role.name,
    jsonb_build_object('permissions', jsonb_build_object('from', to_jsonb(v_from), 'to', to_jsonb(v_to))),
    null, left(p_request_id, 100));
  return true;
end;
$$;

-- A stable key from a name: lowercase letters, digits and underscores, made unique.
create or replace function private.new_role_key(p_name text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_base text := left(btrim(regexp_replace(lower(p_name), '[^a-z0-9]+', '_', 'g'), '_'), 40);
  v_key  text;
  v_n    integer := 1;
begin
  if v_base !~ '^[a-z]' then
    v_base := left('role_' || v_base, 40);
  end if;
  v_base := rtrim(v_base, '_');
  if char_length(v_base) < 2 then
    v_base := 'role';
  end if;
  v_key := v_base;
  while exists (select 1 from public.roles where key = v_key) loop
    v_n := v_n + 1;
    v_key := v_base || '_' || v_n;
  end loop;
  return v_key;
end;
$$;

revoke all on function private.role_permission_keys(uuid) from public, anon, authenticated;
revoke all on function private.assert_not_own_role(uuid, uuid) from public, anon, authenticated;
revoke all on function private.assert_role_admins_remain() from public, anon, authenticated;
revoke all on function private.check_role(uuid, text, text) from public, anon, authenticated;
revoke all on function private.apply_role_permissions(uuid, uuid, text[], text, text)
  from public, anon, authenticated;
revoke all on function private.new_role_key(text) from public, anon, authenticated;


-- =======================================================================================
-- Role functions (roles.update; list_role_history needs roles.view)
-- =======================================================================================

-- Adds a role, optionally with the permissions of an existing one. Returns its id.
create or replace function public.create_role(
  p_name text, p_description text default null, p_copy_from uuid default null,
  p_request_id text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('roles.update');
  v_name  text;
  v_desc  text;
  v_copy  public.roles;
  v_id    uuid;
begin
  select c.p_name, c.p_description into v_name, v_desc from private.check_role(null, p_name, p_description) c;
  if p_copy_from is not null then
    select * into v_copy from public.roles where id = p_copy_from;
    if not found then
      raise exception 'The role to copy was not found' using errcode = 'no_data_found';
    end if;
  end if;

  insert into public.roles (key, name, description, is_system, sort_order)
  values (private.new_role_key(v_name), v_name, v_desc, false,
          (select coalesce(max(sort_order), 0) + 1 from public.roles))
  returning id into v_id;

  if p_copy_from is not null then
    insert into public.role_permissions (role_id, permission_id, created_by)
    select v_id, rp.permission_id, v_actor from public.role_permissions rp where rp.role_id = p_copy_from;
  end if;

  perform private.write_audit(
    'user', v_actor, 'role.created', 'role', v_id, 'Role added: ' || v_name,
    jsonb_build_object('name', jsonb_build_object('from', null, 'to', v_name),
                       'permissions', jsonb_build_object('from', '[]'::jsonb,
                                                         'to', to_jsonb(private.role_permission_keys(v_id))))
      || case when p_copy_from is null then '{}'::jsonb
              else jsonb_build_object('copied_from', jsonb_build_object('from', null, 'to', v_copy.name)) end,
    null, left(p_request_id, 100));
  return v_id;
end;
$$;

-- Renames a role or changes its description. Returns false when nothing changed.
create or replace function public.update_role(
  p_role_id uuid, p_name text, p_description text default null, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := private.require_permission('roles.update');
  v_role    public.roles;
  v_name    text;
  v_desc    text;
  v_changes jsonb := '{}'::jsonb;
begin
  select * into v_role from public.roles where id = p_role_id for update;
  if not found then
    raise exception 'Role not found' using errcode = 'no_data_found';
  end if;
  select c.p_name, c.p_description into v_name, v_desc from private.check_role(p_role_id, p_name, p_description) c;

  if v_name is distinct from v_role.name then
    v_changes := v_changes || jsonb_build_object('name', jsonb_build_object('from', v_role.name, 'to', v_name));
  end if;
  if v_desc is distinct from v_role.description then
    v_changes := v_changes || jsonb_build_object('description', jsonb_build_object('from', v_role.description, 'to', v_desc));
  end if;
  if v_changes = '{}'::jsonb then
    return false;
  end if;

  update public.roles set name = v_name, description = v_desc where id = p_role_id;

  perform private.write_audit(
    'user', v_actor, 'role.updated', 'role', p_role_id, 'Role changed: ' || v_name,
    v_changes, null, left(p_request_id, 100));
  return true;
end;
$$;

-- Sets exactly which permissions a role grants. p_version is the role's updated_at as the
-- screen last read it; if the role changed since, the save is refused (40001).
create or replace function public.set_role_permissions(
  p_role_id uuid, p_permission_keys text[], p_version timestamptz, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('roles.update');
  v_role  public.roles;
begin
  select * into v_role from public.roles where id = p_role_id for update;
  if not found then
    raise exception 'Role not found' using errcode = 'no_data_found';
  end if;
  if not v_role.is_active then
    raise exception 'Restore this role before changing its permissions'
      using errcode = 'invalid_parameter_value';
  end if;
  perform private.assert_not_own_role(v_actor, p_role_id);
  if p_version is null or p_version <> v_role.updated_at then
    raise exception 'This role was changed by someone else' using errcode = 'serialization_failure';
  end if;
  return private.apply_role_permissions(v_actor, p_role_id, p_permission_keys,
                                        'role.permissions_changed', p_request_id);
end;
$$;

-- Puts back the permissions a role had just before an earlier change (from its history).
create or replace function public.restore_role_permissions(
  p_history_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('roles.update');
  v_entry public.audit_logs;
  v_role  public.roles;
  v_keys  text[];
begin
  select * into v_entry from public.audit_logs
   where id = p_history_id and resource_type = 'role'
     and action in ('role.permissions_changed', 'role.permissions_restored');
  if not found then
    raise exception 'History entry not found' using errcode = 'no_data_found';
  end if;
  select * into v_role from public.roles where id = v_entry.resource_id for update;
  if not found then
    raise exception 'Role not found' using errcode = 'no_data_found';
  end if;
  if not v_role.is_active then
    raise exception 'Restore this role before changing its permissions'
      using errcode = 'invalid_parameter_value';
  end if;
  perform private.assert_not_own_role(v_actor, v_role.id);
  select coalesce(array_agg(k), '{}') into v_keys
    from jsonb_array_elements_text(v_entry.changes #> '{permissions,from}') k;
  return private.apply_role_permissions(v_actor, v_role.id, v_keys,
                                        'role.permissions_restored', p_request_id);
end;
$$;

-- Retire (p_retire = true) or restore a role. Returns false when it already has that status.
create or replace function private.set_role_status(
  p_actor uuid, p_role_id uuid, p_retire boolean, p_request_id text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_role  public.roles;
  v_users integer;
begin
  select * into v_role from public.roles where id = p_role_id for update;
  if not found then
    raise exception 'Role not found' using errcode = 'no_data_found';
  end if;
  if v_role.is_active = not p_retire then
    return false;
  end if;
  if p_retire then
    perform private.assert_not_own_role(p_actor, p_role_id);
    select count(*) into v_users from public.user_roles
     where role_id = p_role_id and revoked_at is null;
    if v_users > 0 then
      raise exception 'Move the % % on this role to another role first', v_users,
        case when v_users = 1 then 'user' else 'users' end
        using errcode = 'check_violation';
    end if;
  end if;

  update public.roles set is_active = not p_retire where id = p_role_id;
  perform private.assert_role_admins_remain();

  perform private.write_audit(
    'user', p_actor, case when p_retire then 'role.retired' else 'role.restored' end,
    'role', p_role_id,
    case when p_retire then 'Role retired: ' else 'Role restored: ' end || v_role.name,
    jsonb_build_object('name', jsonb_build_object('from', v_role.name, 'to', v_role.name)),
    null, left(p_request_id, 100));
  return true;
end;
$$;

revoke all on function private.set_role_status(uuid, uuid, boolean, text)
  from public, anon, authenticated;

create or replace function public.retire_role(p_role_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.set_role_status(private.require_permission('roles.update'), p_role_id, true, p_request_id);
end;
$$;

create or replace function public.restore_role(p_role_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.set_role_status(private.require_permission('roles.update'), p_role_id, false, p_request_id);
end;
$$;

-- One role's change history, newest first, for the History panel (roles.view).
create or replace function public.list_role_history(
  p_role_id uuid,
  p_limit   integer default 10,
  p_offset  integer default 0
)
returns table (
  id          uuid,
  occurred_at timestamptz,
  action      text,
  detail      text,
  actor_name  text,
  can_restore boolean,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('roles.view');
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Page size must be 1 to 100' using errcode = 'invalid_parameter_value';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'Offset must be 0 or more' using errcode = 'invalid_parameter_value';
  end if;
  if not exists (select 1 from public.roles r where r.id = p_role_id) then
    raise exception 'Role not found' using errcode = 'no_data_found';
  end if;

  return query
  select a.id, a.occurred_at, a.action, private.audit_detail(a.action, a.changes),
         p.display_name,
         a.action in ('role.permissions_changed', 'role.permissions_restored'),
         count(*) over ()
  from public.audit_logs a
  left join public.profiles p on p.id = a.actor_id
  where a.resource_type = 'role' and a.resource_id = p_role_id
  order by a.occurred_at desc, a.id desc
  limit p_limit
  offset p_offset;
end;
$$;


-- =======================================================================================
-- Change history: readable details for role events, and the Roles filter
-- =======================================================================================

-- Permission labels for a list of keys, in screen order of the keys given.
create or replace function private.permission_labels(p_keys jsonb)
returns text
language sql
stable
set search_path = ''
as $$
  select string_agg(coalesce(pm.label, pm.description, k.key), ', ' order by k.ord)
  from jsonb_array_elements_text(coalesce(p_keys, '[]'::jsonb)) with ordinality as k (key, ord)
  left join public.permissions pm on pm.key = k.key;
$$;

revoke all on function private.permission_labels(jsonb) from public, anon, authenticated;

-- Same as migration 19, plus the role events.
create or replace function private.audit_detail(p_action text, p_changes jsonb)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_action = 'user.role_changed' then
      coalesce((select r.name from public.roles r where r.key = p_changes #>> '{role,from}'),
               p_changes #>> '{role,from}', 'No role')
      || ' → ' ||
      coalesce((select r.name from public.roles r where r.key = p_changes #>> '{role,to}'),
               p_changes #>> '{role,to}')
    when p_action = 'user.profile_updated' then
      (p_changes #>> '{display_name,from}') || ' → ' || (p_changes #>> '{display_name,to}')
    when p_action in ('setting.changed', 'setting.restored') then
      (p_changes #>> '{value,from}') || ' → ' || (p_changes #>> '{value,to}')
    when p_action = 'list_item.created' then
      (p_changes #>> '{name,to}') || coalesce(' (' || (p_changes #>> '{code,to}') || ')', '')
    when p_action = 'list_item.updated' then
      concat_ws('; ',
        case when p_changes ? 'name' then
          (p_changes #>> '{name,from}') || ' → ' || (p_changes #>> '{name,to}') end,
        case when p_changes ? 'code' then
          'code ' || coalesce(p_changes #>> '{code,from}', 'none') || ' → '
                  || coalesce(p_changes #>> '{code,to}', 'none') end)
    when p_action in ('list_item.retired', 'list_item.restored') then
      p_changes #>> '{name,to}'
    when p_action = 'role.created' then
      (p_changes #>> '{name,to}')
      || coalesce(', copied from ' || (p_changes #>> '{copied_from,to}'), '')
    when p_action = 'role.updated' then
      concat_ws('; ',
        case when p_changes ? 'name' then
          (p_changes #>> '{name,from}') || ' → ' || (p_changes #>> '{name,to}') end,
        case when p_changes ? 'description' then 'description changed' end)
    when p_action in ('role.permissions_changed', 'role.permissions_restored') then
      coalesce(nullif(concat_ws('; ',
        'Added: ' || private.permission_labels(
          (select jsonb_agg(k) from jsonb_array_elements_text(p_changes #> '{permissions,to}') k
            where not (p_changes #> '{permissions,from}') ? k)),
        'Removed: ' || private.permission_labels(
          (select jsonb_agg(k) from jsonb_array_elements_text(p_changes #> '{permissions,from}') k
            where not (p_changes #> '{permissions,to}') ? k))), ''), 'No change')
    when p_action in ('role.retired', 'role.restored') then
      p_changes #>> '{name,to}'
  end;
$$;

revoke all on function private.audit_detail(text, jsonb) from public, anon, authenticated;

-- Same signature as migrations 17 and 19. Adds the 'roles' event group and names the role
-- an entry is about.
create or replace function public.list_audit_logs(
  p_from   date    default null,
  p_to     date    default null,
  p_tz     text    default 'UTC',
  p_event  text    default null,
  p_about  text    default null,
  p_actor  text    default null,
  p_limit  integer default 25,
  p_offset integer default 0
)
returns table (
  id          uuid,
  occurred_at timestamptz,
  action      text,
  summary     text,
  detail      text,
  actor_type  text,
  actor_id    uuid,
  actor_name  text,
  about_id    uuid,
  about_name  text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz    text := coalesce(nullif(btrim(p_tz), ''), 'UTC');
  v_event text := nullif(btrim(coalesce(p_event, '')), '');
  v_about text := nullif(btrim(coalesce(p_about, '')), '');
  v_actor text := nullif(btrim(coalesce(p_actor, '')), '');
  v_start timestamptz;
  v_end   timestamptz;
begin
  perform private.require_permission('audit_logs.view');

  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_tz) then
    raise exception 'Unknown time zone: %', v_tz using errcode = 'invalid_parameter_value';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'The start date is after the end date' using errcode = 'invalid_parameter_value';
  end if;
  if v_event is not null
     and v_event not in ('changes', 'sign_ins', 'settings', 'lists', 'roles')
     and v_event !~ '^[a-z][a-z_]*\.[a-z][a-z_]*$' then
    raise exception 'Unknown event: %', v_event using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_about) > 100 or char_length(v_actor) > 100 then
    raise exception 'Search text is too long' using errcode = 'invalid_parameter_value';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Page size must be 1 to 100' using errcode = 'invalid_parameter_value';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'Offset must be 0 or more' using errcode = 'invalid_parameter_value';
  end if;

  v_start := p_from::timestamp at time zone v_tz;
  v_end   := (p_to + 1)::timestamp at time zone v_tz;

  v_about := replace(replace(replace(v_about, '\', '\\'), '%', '\%'), '_', '\_');
  v_actor := replace(replace(replace(v_actor, '\', '\\'), '%', '\%'), '_', '\_');

  return query
  select
    a.id,
    a.occurred_at,
    a.action,
    a.summary,
    private.audit_detail(a.action, a.changes),
    a.actor_type,
    a.actor_id,
    ap.display_name,
    case when a.resource_type = 'user' then a.resource_id end,
    coalesce(tp.display_name, ts.name, ti.name, tr.name),
    count(*) over ()
  from public.audit_logs a
  left join public.profiles ap on ap.id = a.actor_id
  left join public.profiles tp on a.resource_type = 'user' and tp.id = a.resource_id
  left join public.settings ts on a.resource_type = 'setting' and ts.id = a.resource_id
  left join public.list_items ti on a.resource_type = 'list_item' and ti.id = a.resource_id
  left join public.roles tr on a.resource_type = 'role' and tr.id = a.resource_id
  where (v_start is null or a.occurred_at >= v_start)
    and (v_end is null or a.occurred_at < v_end)
    and (v_event is null
         or (v_event = 'changes'  and a.action like 'user.%')
         or (v_event = 'sign_ins' and a.action like 'auth.%')
         or (v_event = 'settings' and a.action like 'setting.%')
         or (v_event = 'lists'    and a.action like 'list\_item.%')
         or (v_event = 'roles'    and a.action like 'role.%')
         or a.action = v_event)
    and (v_about is null
         or tp.display_name ilike '%' || v_about || '%'
         or tp.email ilike '%' || v_about || '%'
         or ts.name ilike '%' || v_about || '%'
         or ti.name ilike '%' || v_about || '%'
         or tr.name ilike '%' || v_about || '%')
    and (v_actor is null
         or ap.display_name ilike '%' || v_actor || '%'
         or ap.email ilike '%' || v_actor || '%')
  order by a.occurred_at desc, a.id desc
  limit p_limit
  offset p_offset;
end;
$$;


-- =======================================================================================
-- Who may call the public functions: signed-in users only; each checks its permission
-- =======================================================================================

revoke all on function public.create_role(text, text, uuid, text) from public, anon;
revoke all on function public.update_role(uuid, text, text, text) from public, anon;
revoke all on function public.set_role_permissions(uuid, text[], timestamptz, text) from public, anon;
revoke all on function public.restore_role_permissions(uuid, text) from public, anon;
revoke all on function public.retire_role(uuid, text) from public, anon;
revoke all on function public.restore_role(uuid, text) from public, anon;
revoke all on function public.list_role_history(uuid, integer, integer) from public, anon;

grant execute on function public.create_role(text, text, uuid, text) to authenticated;
grant execute on function public.update_role(uuid, text, text, text) to authenticated;
grant execute on function public.set_role_permissions(uuid, text[], timestamptz, text) to authenticated;
grant execute on function public.restore_role_permissions(uuid, text) to authenticated;
grant execute on function public.retire_role(uuid, text) to authenticated;
grant execute on function public.restore_role(uuid, text) to authenticated;
grant execute on function public.list_role_history(uuid, integer, integer) to authenticated;
