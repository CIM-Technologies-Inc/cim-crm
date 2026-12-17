-- Migration 19: Settings & Lists (tracker M1-7 and M1-8).
--
-- Built ahead of kickoff §4.2 by the product owner's decision on 2026-12-17, with defaults
-- the team can change later as data (docs/decisions/open-decisions.md):
--   * settings       system values an Administrator can change, each change kept as a
--                    version that can be restored. Only the two values that already existed
--                    are moved here: the idle sign-out (8 hours, was src/config/session.ts)
--                    and the temporary password lifetime (24 hours, was a fixed value in
--                    private.temporary_password_lifetime()).
--   * lists          editable lists (brands, channels, industries, reasons, campaign types,
--                    currencies). One table holds every list's items, so a new list is one
--                    row of data. Lists start EMPTY: the team adds the real items. Items are
--                    retired and restored, never deleted, so later records that point to them
--                    never break. Later modules link to an item with (list_key, id) so the
--                    database checks the item comes from the right list.
--   * permissions    settings.view, settings.update and lists.update, Administrator only (OD-5).
-- Every change is written to the change history in the same transaction (kickoff §5.3).


-- =======================================================================================
-- Tables
-- =======================================================================================

create table public.settings (
  id          uuid        primary key default gen_random_uuid(),
  key         text        not null,
  name        text        not null,
  description text,
  value_type  text        not null,
  value       jsonb       not null,
  unit        text,
  min_value   numeric,
  max_value   numeric,
  sort_order  smallint    not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid        references public.profiles (id),

  constraint settings_key_key unique (key),
  constraint settings_key_format check (key ~ '^[a-z][a-z_]*(\.[a-z][a-z_]*)+$'),
  constraint settings_name_length check (char_length(btrim(name)) between 1 and 100),
  constraint settings_value_type_check check (value_type in ('integer')),
  constraint settings_bounds_order check (min_value is null or max_value is null or min_value <= max_value)
);

comment on table public.settings is
  'System values an Administrator can change (kickoff §7, tracker M1-7). One row per setting; '
  'new settings are added by migration. Written only by update_setting and restore_setting_version.';
comment on column public.settings.value is
  'The current value as JSON, checked against value_type, min_value and max_value.';

create trigger settings_set_updated_at
  before update on public.settings
  for each row execute function private.set_updated_at();


create table public.setting_versions (
  id             uuid        primary key default gen_random_uuid(),
  setting_id     uuid        not null references public.settings (id) on delete restrict,
  value          jsonb       not null,
  previous_value jsonb,
  change_kind    text        not null,
  restored_from  uuid        references public.setting_versions (id),
  changed_at     timestamptz not null default clock_timestamp(),
  changed_by     uuid        references public.profiles (id),

  constraint setting_versions_change_kind_check
    check (change_kind in ('initial', 'changed', 'restored')),
  constraint setting_versions_restored_from_consistent
    check ((change_kind = 'restored') = (restored_from is not null))
);

comment on table public.setting_versions is
  'Every value a setting has had, newest last. A restore adds a new version; nothing is '
  'overwritten or deleted.';

create index setting_versions_setting_idx on public.setting_versions (setting_id, changed_at desc);


create table public.lists (
  key         text        primary key,
  name        text        not null,
  description text,
  sort_order  smallint    not null default 0,
  created_at  timestamptz not null default now(),

  constraint lists_key_format check (key ~ '^[a-z][a-z_]{1,49}$'),
  constraint lists_name_length check (char_length(btrim(name)) between 1 and 100)
);

comment on table public.lists is
  'The editable lists (tracker M1-8). Adding, renaming or removing a list is a row of data, '
  'added by migration.';


create table public.list_items (
  id          uuid        primary key default gen_random_uuid(),
  list_key    text        not null references public.lists (key) on delete restrict,
  name        text        not null,
  code        text,
  status      text        not null default 'active',
  retired_at  timestamptz,
  retired_by  uuid        references public.profiles (id),
  created_at  timestamptz not null default now(),
  created_by  uuid        references public.profiles (id),
  updated_at  timestamptz not null default now(),
  updated_by  uuid        references public.profiles (id),

  constraint list_items_name_trimmed check (name = btrim(name)),
  constraint list_items_name_length check (char_length(name) between 1 and 100),
  constraint list_items_code_trimmed check (code is null or code = btrim(code)),
  constraint list_items_code_length check (code is null or char_length(code) between 1 and 20),
  constraint list_items_status_check check (status in ('active', 'retired')),
  constraint list_items_retired_consistent check ((status = 'retired') = (retired_at is not null)),
  -- Later modules reference (list_key, id), so the database checks the list as well.
  constraint list_items_list_key_id_key unique (list_key, id)
);

comment on table public.list_items is
  'Items of every editable list. Retired, never deleted. Written only by the list_item '
  'functions below.';
comment on column public.list_items.code is
  'Optional short code, for example a currency code. Unique within its list when given.';

-- Names and codes are unique within a list, ignoring case, retired items included.
create unique index list_items_name_unique on public.list_items (list_key, lower(name));
create unique index list_items_code_unique on public.list_items (list_key, lower(code))
  where code is not null;

create trigger list_items_set_updated_at
  before update on public.list_items
  for each row execute function private.set_updated_at();


-- =======================================================================================
-- Reference data: the two settings, the six lists and three permissions
-- =======================================================================================

insert into public.settings
  (key, name, description, value_type, value, unit, min_value, max_value, sort_order)
values
  ('session.idle_timeout_hours', 'Idle sign-out',
   'Users are signed out after this many hours with no activity (OD-6).',
   'integer', '8', 'hours', 1, 24, 1),
  ('auth.temporary_password_lifetime_hours', 'Temporary password expiry',
   'A temporary password that has not been changed stops working after this many hours. '
   'Applies to temporary passwords already given out (OD-12).',
   'integer', '24', 'hours', 1, 72, 2)
on conflict (key) do nothing;

insert into public.setting_versions (setting_id, value, change_kind)
select s.id, s.value, 'initial'
from public.settings s
where not exists (select 1 from public.setting_versions v where v.setting_id = s.id);

insert into public.lists (key, name, sort_order) values
  ('brands',         'Brands',         1),
  ('channels',       'Channels',       2),
  ('industries',     'Industries',     3),
  ('reasons',        'Reasons',        4),
  ('campaign_types', 'Campaign types', 5),
  ('currencies',     'Currencies',     6)
on conflict (key) do nothing;

insert into public.permissions (key, module, action, description) values
  ('settings.view',   'settings', 'view',   'See system settings and the editable lists.'),
  ('settings.update', 'settings', 'update', 'Change system settings and restore earlier values.'),
  ('lists.update',    'lists',    'update', 'Add, rename, retire and restore items in the editable lists.')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.key = 'administrator'
  and p.key in ('settings.view', 'settings.update', 'lists.update')
on conflict (role_id, permission_id) do nothing;


-- =======================================================================================
-- Row Level Security: read with settings.view; no direct writes for any client role
-- =======================================================================================

alter table public.settings         enable row level security;
alter table public.setting_versions enable row level security;
alter table public.lists            enable row level security;
alter table public.list_items       enable row level security;

revoke all on table
  public.settings, public.setting_versions, public.lists, public.list_items
  from anon, authenticated, service_role;
grant select on table
  public.settings, public.setting_versions, public.lists, public.list_items
  to authenticated;

create policy "settings: read with settings.view"
  on public.settings for select to authenticated
  using ((select public.has_permission('settings.view')));

create policy "setting_versions: read with settings.view"
  on public.setting_versions for select to authenticated
  using ((select public.has_permission('settings.view')));

create policy "lists: read with settings.view"
  on public.lists for select to authenticated
  using ((select public.has_permission('settings.view')));

create policy "list_items: read with settings.view"
  on public.list_items for select to authenticated
  using ((select public.has_permission('settings.view')));


-- =======================================================================================
-- Settings are read by the rest of the system through these
-- =======================================================================================

-- A whole-number setting, or the fallback if it is missing or unreadable.
create or replace function private.setting_integer(p_key text, p_fallback integer)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select case when jsonb_typeof(s.value) = 'number' then (s.value #>> '{}')::numeric::integer end
       from public.settings s where s.key = p_key),
    p_fallback);
$$;

revoke all on function private.setting_integer(text, integer) from public, anon, authenticated;

-- Migration 6 kept the lifetime in this one function so that only its body changes now.
create or replace function private.temporary_password_lifetime()
returns interval
language sql
stable
set search_path = ''
as $$
  select make_interval(hours => private.setting_integer('auth.temporary_password_lifetime_hours', 24));
$$;

revoke all on function private.temporary_password_lifetime() from public, anon, authenticated;

-- my_account_state also returns the idle sign-out, so the proxy reads it in the call it
-- already makes on every request. A new column, so it is dropped and created again.
drop function public.my_account_state();

create function public.my_account_state()
returns table (
  status                text,
  must_change_password  boolean,
  temp_password_expired boolean,
  session_superseded    boolean,
  session_ended         boolean,
  idle_timeout_hours    integer
)
language sql
stable
security definer
set search_path = ''
as $$
  with t as (
    select
      nullif((select auth.jwt()) ->> 'session_id', '')::uuid as session_id,
      to_timestamp(nullif((select auth.jwt()) ->> 'iat', '')::double precision) as issued_at
  )
  select p.status,
         p.must_change_password,
         private.temporary_password_expired(p.id),
         st.state = 'superseded',
         st.state = 'ended',
         private.setting_integer('session.idle_timeout_hours', 8)
  from public.profiles p
  cross join t
  cross join lateral (select private.session_state(p.id, t.session_id, t.issued_at) as state) st
  where p.id = (select auth.uid());
$$;

comment on function public.my_account_state() is
  'The caller''s own account state, for the proxy. session_superseded: the session or token is '
  'older than the current temporary password (an Administrator reset it). session_ended: '
  'Supabase Auth no longer has this session. idle_timeout_hours: the Idle sign-out setting.';

revoke all on function public.my_account_state() from public, anon;
grant execute on function public.my_account_state() to authenticated;


-- =======================================================================================
-- Settings: read and change (settings.view / settings.update)
-- =======================================================================================

create or replace function public.list_settings()
returns table (
  id              uuid,
  key             text,
  name            text,
  description     text,
  value_type      text,
  value           jsonb,
  unit            text,
  min_value       numeric,
  max_value       numeric,
  updated_at      timestamptz,
  updated_by_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('settings.view');
  return query
  select s.id, s.key, s.name, s.description, s.value_type, s.value, s.unit,
         s.min_value, s.max_value, s.updated_at, p.display_name
  from public.settings s
  left join public.profiles p on p.id = s.updated_by
  order by s.sort_order, s.name;
end;
$$;

create or replace function public.list_setting_history(
  p_setting_id uuid,
  p_limit      integer default 10,
  p_offset     integer default 0
)
returns table (
  id              uuid,
  value           jsonb,
  previous_value  jsonb,
  change_kind     text,
  restored_from   uuid,
  changed_at      timestamptz,
  changed_by_name text,
  is_current      boolean,
  total_count     bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('settings.view');
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Page size must be 1 to 100' using errcode = 'invalid_parameter_value';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'Offset must be 0 or more' using errcode = 'invalid_parameter_value';
  end if;
  if not exists (select 1 from public.settings s where s.id = p_setting_id) then
    raise exception 'Setting not found' using errcode = 'no_data_found';
  end if;

  return query
  select v.id, v.value, v.previous_value, v.change_kind, v.restored_from, v.changed_at,
         p.display_name,
         v.id = (select v2.id from public.setting_versions v2
                  where v2.setting_id = p_setting_id
                  order by v2.changed_at desc, v2.id desc limit 1),
         count(*) over ()
  from public.setting_versions v
  left join public.profiles p on p.id = v.changed_by
  where v.setting_id = p_setting_id
  order by v.changed_at desc, v.id desc
  limit p_limit
  offset p_offset;
end;
$$;

-- Shared by update and restore: checks the value, saves it and its version, writes the
-- change history. Returns false (and writes nothing) when the value is already current.
create or replace function private.apply_setting(
  p_actor         uuid,
  p_setting_id    uuid,
  p_value         jsonb,
  p_restored_from uuid,
  p_request_id    text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_setting public.settings;
  v_number  numeric;
begin
  select * into v_setting from public.settings where id = p_setting_id for update;
  if not found then
    raise exception 'Setting not found' using errcode = 'no_data_found';
  end if;

  if v_setting.value_type = 'integer' then
    if p_value is null or jsonb_typeof(p_value) <> 'number' then
      raise exception '% must be a whole number', v_setting.name using errcode = 'invalid_parameter_value';
    end if;
    v_number := (p_value #>> '{}')::numeric;
    if v_number <> trunc(v_number) then
      raise exception '% must be a whole number', v_setting.name using errcode = 'invalid_parameter_value';
    end if;
    if (v_setting.min_value is not null and v_number < v_setting.min_value)
       or (v_setting.max_value is not null and v_number > v_setting.max_value) then
      raise exception '% must be between % and %', v_setting.name,
        v_setting.min_value, v_setting.max_value using errcode = 'invalid_parameter_value';
    end if;
    p_value := to_jsonb(v_number::integer);
  else
    raise exception 'Unsupported setting type: %', v_setting.value_type
      using errcode = 'invalid_parameter_value';
  end if;

  if p_value = v_setting.value then
    return false;
  end if;

  update public.settings set value = p_value, updated_by = p_actor where id = p_setting_id;

  insert into public.setting_versions
    (setting_id, value, previous_value, change_kind, restored_from, changed_by)
  values
    (p_setting_id, p_value, v_setting.value,
     case when p_restored_from is null then 'changed' else 'restored' end,
     p_restored_from, p_actor);

  perform private.write_audit(
    'user', p_actor,
    case when p_restored_from is null then 'setting.changed' else 'setting.restored' end,
    'setting', p_setting_id,
    case when p_restored_from is null then 'Setting changed: ' else 'Setting restored: ' end
      || v_setting.name || coalesce(' (' || v_setting.unit || ')', ''),
    jsonb_build_object('value', jsonb_build_object('from', v_setting.value, 'to', p_value)),
    null, left(p_request_id, 100));
  return true;
end;
$$;

revoke all on function private.apply_setting(uuid, uuid, jsonb, uuid, text)
  from public, anon, authenticated;

create or replace function public.update_setting(
  p_setting_id uuid, p_value jsonb, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('settings.update');
begin
  return private.apply_setting(v_actor, p_setting_id, p_value, null, p_request_id);
end;
$$;

-- Puts an earlier version's value back. It is checked against today's limits and saved as a
-- new version, so the history keeps every step.
create or replace function public.restore_setting_version(
  p_version_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := private.require_permission('settings.update');
  v_version public.setting_versions;
begin
  select * into v_version from public.setting_versions where id = p_version_id;
  if not found then
    raise exception 'Version not found' using errcode = 'no_data_found';
  end if;
  return private.apply_setting(v_actor, v_version.setting_id, v_version.value, v_version.id, p_request_id);
end;
$$;


-- =======================================================================================
-- Lists: read (settings.view) and change items (lists.update)
-- =======================================================================================

create or replace function public.list_lists()
returns table (
  key           text,
  name          text,
  description   text,
  active_count  bigint,
  retired_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('settings.view');
  return query
  select l.key, l.name, l.description,
         count(i.id) filter (where i.status = 'active'),
         count(i.id) filter (where i.status = 'retired')
  from public.lists l
  left join public.list_items i on i.list_key = l.key
  group by l.key, l.name, l.description, l.sort_order
  order by l.sort_order, l.name;
end;
$$;

-- Trims the name and code, checks them and that they are free in the list.
create or replace function private.check_list_item(
  p_list_key text, p_item_id uuid, inout p_name text, inout p_code text)
language plpgsql
stable
set search_path = ''
as $$
begin
  p_name := btrim(coalesce(p_name, ''));
  p_code := nullif(btrim(coalesce(p_code, '')), '');
  if char_length(p_name) not between 1 and 100 then
    raise exception 'Enter a name of 1 to 100 characters' using errcode = 'invalid_parameter_value';
  end if;
  if p_code is not null and char_length(p_code) > 20 then
    raise exception 'The code can be up to 20 characters' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from public.list_items i
              where i.list_key = p_list_key and lower(i.name) = lower(p_name)
                and i.id is distinct from p_item_id) then
    raise exception 'This list already has an item named %', p_name using errcode = 'unique_violation';
  end if;
  if p_code is not null and exists (
       select 1 from public.list_items i
        where i.list_key = p_list_key and lower(i.code) = lower(p_code)
          and i.id is distinct from p_item_id) then
    raise exception 'This list already has an item with the code %', p_code using errcode = 'unique_violation';
  end if;
end;
$$;

revoke all on function private.check_list_item(text, uuid, text, text) from public, anon, authenticated;

create or replace function public.create_list_item(
  p_list_key text, p_name text, p_code text default null, p_request_id text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('lists.update');
  v_list  public.lists;
  v_name  text;
  v_code  text;
  v_id    uuid;
begin
  select * into v_list from public.lists where key = p_list_key;
  if not found then
    raise exception 'List not found' using errcode = 'no_data_found';
  end if;
  select c.p_name, c.p_code into v_name, v_code
    from private.check_list_item(p_list_key, null, p_name, p_code) c;

  insert into public.list_items (list_key, name, code, created_by, updated_by)
  values (p_list_key, v_name, v_code, v_actor, v_actor)
  returning id into v_id;

  perform private.write_audit(
    'user', v_actor, 'list_item.created', 'list_item', v_id,
    'List item added to ' || v_list.name,
    jsonb_build_object('name', jsonb_build_object('from', null, 'to', v_name))
      || case when v_code is null then '{}'::jsonb
              else jsonb_build_object('code', jsonb_build_object('from', null, 'to', v_code)) end,
    null, left(p_request_id, 100));
  return v_id;
end;
$$;

-- Rename an item or change its code. Returns false when nothing changed.
create or replace function public.update_list_item(
  p_item_id uuid, p_name text, p_code text default null, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := private.require_permission('lists.update');
  v_item    public.list_items;
  v_name    text;
  v_code    text;
  v_changes jsonb := '{}'::jsonb;
begin
  select * into v_item from public.list_items where id = p_item_id for update;
  if not found then
    raise exception 'List item not found' using errcode = 'no_data_found';
  end if;
  select c.p_name, c.p_code into v_name, v_code
    from private.check_list_item(v_item.list_key, p_item_id, p_name, p_code) c;

  if v_name is distinct from v_item.name then
    v_changes := v_changes || jsonb_build_object('name', jsonb_build_object('from', v_item.name, 'to', v_name));
  end if;
  if v_code is distinct from v_item.code then
    v_changes := v_changes || jsonb_build_object('code', jsonb_build_object('from', v_item.code, 'to', v_code));
  end if;
  if v_changes = '{}'::jsonb then
    return false;
  end if;

  update public.list_items set name = v_name, code = v_code, updated_by = v_actor where id = p_item_id;

  perform private.write_audit(
    'user', v_actor, 'list_item.updated', 'list_item', p_item_id,
    'List item changed in ' || (select l.name from public.lists l where l.key = v_item.list_key),
    v_changes, null, left(p_request_id, 100));
  return true;
end;
$$;

-- Retire (p_retire = true) or restore an item. Returns false when it already has that status.
create or replace function private.set_list_item_status(
  p_actor uuid, p_item_id uuid, p_retire boolean, p_request_id text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_item public.list_items;
begin
  select * into v_item from public.list_items where id = p_item_id for update;
  if not found then
    raise exception 'List item not found' using errcode = 'no_data_found';
  end if;
  if (v_item.status = 'retired') = p_retire then
    return false;
  end if;

  update public.list_items
     set status     = case when p_retire then 'retired' else 'active' end,
         retired_at = case when p_retire then now() end,
         retired_by = case when p_retire then p_actor end,
         updated_by = p_actor
   where id = p_item_id;

  perform private.write_audit(
    'user', p_actor,
    case when p_retire then 'list_item.retired' else 'list_item.restored' end,
    'list_item', p_item_id,
    case when p_retire then 'List item retired in ' else 'List item restored in ' end
      || (select l.name from public.lists l where l.key = v_item.list_key),
    jsonb_build_object('name', jsonb_build_object('from', v_item.name, 'to', v_item.name)),
    null, left(p_request_id, 100));
  return true;
end;
$$;

revoke all on function private.set_list_item_status(uuid, uuid, boolean, text)
  from public, anon, authenticated;

create or replace function public.retire_list_item(p_item_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.set_list_item_status(private.require_permission('lists.update'), p_item_id, true, p_request_id);
end;
$$;

create or replace function public.restore_list_item(p_item_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.set_list_item_status(private.require_permission('lists.update'), p_item_id, false, p_request_id);
end;
$$;


-- =======================================================================================
-- Change history: readable details and the Settings / Lists event filters
-- =======================================================================================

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
  end;
$$;

revoke all on function private.audit_detail(text, jsonb) from public, anon, authenticated;

-- Same signature as migration 17. Adds the 'settings' and 'lists' event groups, and names
-- the setting or list item an entry is about (about_id stays set for users only, since the
-- screen links it to the user page).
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
     and v_event not in ('changes', 'sign_ins', 'settings', 'lists')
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
    coalesce(tp.display_name, ts.name, ti.name),
    count(*) over ()
  from public.audit_logs a
  left join public.profiles ap on ap.id = a.actor_id
  left join public.profiles tp on a.resource_type = 'user' and tp.id = a.resource_id
  left join public.settings ts on a.resource_type = 'setting' and ts.id = a.resource_id
  left join public.list_items ti on a.resource_type = 'list_item' and ti.id = a.resource_id
  where (v_start is null or a.occurred_at >= v_start)
    and (v_end is null or a.occurred_at < v_end)
    and (v_event is null
         or (v_event = 'changes'  and a.action like 'user.%')
         or (v_event = 'sign_ins' and a.action like 'auth.%')
         or (v_event = 'settings' and a.action like 'setting.%')
         or (v_event = 'lists'    and a.action like 'list\_item.%')
         or a.action = v_event)
    and (v_about is null
         or tp.display_name ilike '%' || v_about || '%'
         or tp.email ilike '%' || v_about || '%'
         or ts.name ilike '%' || v_about || '%'
         or ti.name ilike '%' || v_about || '%')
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

revoke all on function public.list_settings() from public, anon;
revoke all on function public.list_setting_history(uuid, integer, integer) from public, anon;
revoke all on function public.update_setting(uuid, jsonb, text) from public, anon;
revoke all on function public.restore_setting_version(uuid, text) from public, anon;
revoke all on function public.list_lists() from public, anon;
revoke all on function public.create_list_item(text, text, text, text) from public, anon;
revoke all on function public.update_list_item(uuid, text, text, text) from public, anon;
revoke all on function public.retire_list_item(uuid, text) from public, anon;
revoke all on function public.restore_list_item(uuid, text) from public, anon;

grant execute on function public.list_settings() to authenticated;
grant execute on function public.list_setting_history(uuid, integer, integer) to authenticated;
grant execute on function public.update_setting(uuid, jsonb, text) to authenticated;
grant execute on function public.restore_setting_version(uuid, text) to authenticated;
grant execute on function public.list_lists() to authenticated;
grant execute on function public.create_list_item(text, text, text, text) to authenticated;
grant execute on function public.update_list_item(uuid, text, text, text) to authenticated;
grant execute on function public.retire_list_item(uuid, text) to authenticated;
grant execute on function public.restore_list_item(uuid, text) to authenticated;
