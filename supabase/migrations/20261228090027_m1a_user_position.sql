-- Migration 27: a user's position (job title), separate from their role.
--
-- The role says what someone can do in CIM CRM; the position is their job title in the
-- office (for example "Graphic Designer" under the Marketing Specialist role). The position
-- is information only: it never grants or removes access.
--
-- How the default works (product owner, 2026-12-28):
--   * profiles.position is NULL while the position follows the role: the position shown is
--     the user's current role name. A user with no position typed by hand therefore moves
--     with their role, and every existing user starts with their role's name.
--   * A position typed by hand is stored and kept when the role changes.
--   * Typing the role's own name, or leaving the field empty, goes back to following the role.
-- Changing the position needs users.update, like the display name. No new permission.
-- A typed change is recorded in Change History as user.position_changed. When a role change
-- moves the position, the role change entry records it (one entry, not two).


-- ---------------------------------------------------------------------------------------
-- 1. The column
-- ---------------------------------------------------------------------------------------
alter table public.profiles add column position text;

alter table public.profiles add constraint profiles_position_length
  check (position is null or char_length(btrim(position)) between 1 and 100);

comment on column public.profiles.position is
  'Job title in the office, typed by hand. NULL means the position follows the user''s '
  'current role name. Information only: access comes from the role (migration 27).';


-- ---------------------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------------------
-- The user's current role name.
create or replace function private.current_role_name(p_user_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  select r.name
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
   where ur.user_id = p_user_id and ur.revoked_at is null;
$$;

-- What to store for a typed position: NULL (follow the role) when empty or the role's name.
create or replace function private.position_to_store(p_position text, p_role_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(btrim(coalesce(p_position, '')), '');
begin
  if v is not null and char_length(v) > 100 then
    raise exception 'Use 100 characters or fewer for the position'
      using errcode = 'check_violation';
  end if;
  if v is null or lower(v) = lower(coalesce(p_role_name, '')) then
    return null;
  end if;
  return v;
end;
$$;

revoke all on function private.current_role_name(uuid) from public, anon, authenticated;
revoke all on function private.position_to_store(text, text) from public, anon, authenticated;


-- ---------------------------------------------------------------------------------------
-- 3. Change a user's position (users.update)
-- ---------------------------------------------------------------------------------------
create or replace function public.update_user_position(
  p_user_id uuid, p_position text, p_request_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := private.require_permission('users.update');
  v_old      text;
  v_role     text;
  v_new      text;
  v_old_shown text;
  v_new_shown text;
begin
  select position into v_old from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'The user does not exist' using errcode = 'no_data_found';
  end if;

  v_role := private.current_role_name(p_user_id);
  v_new := private.position_to_store(p_position, v_role);
  if v_new is not distinct from v_old then
    return;
  end if;

  v_old_shown := coalesce(v_old, v_role);
  v_new_shown := coalesce(v_new, v_role);

  update public.profiles set position = v_new, updated_by = v_actor where id = p_user_id;

  if v_new_shown is distinct from v_old_shown then
    perform private.write_audit('user', v_actor, 'user.position_changed', 'user', p_user_id,
      'Position changed',
      jsonb_build_object('position', jsonb_build_object('from', v_old_shown, 'to', v_new_shown)),
      jsonb_build_object('follows_role', v_new is null),
      left(p_request_id, 100));
  end if;
end;
$$;

comment on function public.update_user_position(uuid, text, text) is
  'Sets a user''s position (users.update). Empty or the role''s name means: follow the role.';

revoke all on function public.update_user_position(uuid, text, text) from public, anon;
grant execute on function public.update_user_position(uuid, text, text) to authenticated;


-- ---------------------------------------------------------------------------------------
-- 4. Role change: the position follows unless it was typed by hand
--    (same signature and rules as migration 9, plus the position step)
-- ---------------------------------------------------------------------------------------
create or replace function public.assign_user_role(
  p_user_id uuid, p_role_id uuid, p_request_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor     uuid := private.require_permission('roles.assign');
  v_current   public.user_roles;
  v_from_key  text;
  v_from_name text;
  v_to        public.roles;
  v_position  text;
begin
  if p_user_id = v_actor then
    raise exception 'You cannot change your own role' using errcode = 'insufficient_privilege';
  end if;

  select position into v_position from public.profiles
   where id = p_user_id and status = 'active'
   for update;
  if not found then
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
    select key, name into v_from_key, v_from_name from public.roles where id = v_current.role_id;
    update public.user_roles set revoked_at = now(), revoked_by = v_actor where id = v_current.id;
  end if;

  insert into public.user_roles (user_id, role_id, assigned_by)
  values (p_user_id, p_role_id, v_actor);

  perform private.assert_admin_remains();

  if v_position is not null and lower(v_position) = lower(v_to.name) then
    -- The typed position is the new role's name: from now on it follows the role.
    update public.profiles set position = null, updated_by = v_actor where id = p_user_id;
  end if;

  -- One entry. While the position follows the role, the entry records that it moved too.
  perform private.write_audit('user', v_actor, 'user.role_changed', 'user', p_user_id,
    'Role changed',
    jsonb_build_object('role', jsonb_build_object('from', v_from_key, 'to', v_to.key))
    || case when v_position is null then
         jsonb_build_object('position', jsonb_build_object('from', v_from_name, 'to', v_to.name))
       else '{}'::jsonb end,
    null, left(p_request_id, 100));
end;
$$;


-- ---------------------------------------------------------------------------------------
-- 5. New accounts may carry a position (same rules as migration 12, plus the position)
-- ---------------------------------------------------------------------------------------
create or replace function private.handle_auth_user_provisioning()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prov      jsonb := new.raw_app_meta_data -> 'crm_provisioning';
  v_actor_id  uuid;
  v_role_id   uuid;
  v_role_key  text;
  v_role_name text;
  v_name      text;
  v_position  text;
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
  new.raw_app_meta_data := new.raw_app_meta_data - 'crm_provisioning';

  select name into v_role_name from public.roles where id = v_role_id;
  v_position := private.position_to_store(v_prov ->> 'position', v_role_name);

  insert into public.profiles
    (id, email, display_name, position, must_change_password, temp_password_set_at,
     created_by, updated_by)
  values
    (new.id, lower(new.email), v_name, v_position, true, now(), v_actor_id, v_actor_id);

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
      'position',     jsonb_build_object('from', null, 'to', coalesce(v_position, v_role_name)),
      'status',       jsonb_build_object('from', null, 'to', 'active')
    ),
    case when v_actor_id is null then jsonb_build_object('bootstrap', true) end,
    left(v_prov ->> 'request_id', 100)
  );

  return new;
end;
$$;

revoke all on function private.handle_auth_user_provisioning() from public, anon, authenticated;


-- ---------------------------------------------------------------------------------------
-- 6. Reads: the Users list and the user page show the position
--    (return columns change, so the functions are dropped and created again)
-- ---------------------------------------------------------------------------------------
drop function public.list_users(text, uuid, text, text, boolean, integer, integer);

create function public.list_users(
  p_search  text    default null,
  p_role_id uuid    default null,
  p_status  text    default null,
  p_sort    text    default 'name',
  p_desc    boolean default false,
  p_limit   integer default 25,
  p_offset  integer default 0
)
returns table (
  id                   uuid,
  email                text,
  display_name         text,
  status               text,
  must_change_password boolean,
  role_id              uuid,
  role_name            text,
  "position"           text,
  last_sign_in_at      timestamptz,
  created_at           timestamptz,
  total_count          bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_desc   boolean := coalesce(p_desc, false);
  v_sort   text := coalesce(p_sort, 'name');
begin
  perform private.require_permission('users.view');

  if p_status is not null and p_status not in ('active', 'deactivated') then
    raise exception 'Unknown status: %', p_status using errcode = 'invalid_parameter_value';
  end if;
  if v_sort not in ('name', 'email', 'last_sign_in', 'created') then
    raise exception 'Unknown sort: %', v_sort using errcode = 'invalid_parameter_value';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Page size must be 1 to 100' using errcode = 'invalid_parameter_value';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'Offset must be 0 or more' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_search) > 100 then
    raise exception 'Search text is too long' using errcode = 'invalid_parameter_value';
  end if;

  -- Search is a plain "contains": %, _ and \ typed by the user are matched literally.
  v_search := replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_');

  return query
  select
    p.id,
    p.email,
    p.display_name,
    p.status,
    p.must_change_password,
    r.id,
    r.name,
    coalesce(p.position, r.name),
    u.last_sign_in_at,
    p.created_at,
    count(*) over ()
  from public.profiles p
  left join public.user_roles ur on ur.user_id = p.id and ur.revoked_at is null
  left join public.roles r       on r.id = ur.role_id
  left join auth.users u         on u.id = p.id
  where (v_search is null
         or p.display_name ilike '%' || v_search || '%'
         or p.email ilike '%' || v_search || '%'
         or coalesce(p.position, r.name) ilike '%' || v_search || '%')
    and (p_role_id is null or ur.role_id = p_role_id)
    and (p_status is null or p.status = p_status)
  order by
    case when v_sort = 'name' and not v_desc then lower(p.display_name) end asc,
    case when v_sort = 'name' and v_desc then lower(p.display_name) end desc,
    case when v_sort = 'email' and not v_desc then p.email end asc,
    case when v_sort = 'email' and v_desc then p.email end desc,
    case when v_sort = 'last_sign_in' and not v_desc then u.last_sign_in_at end asc nulls last,
    case when v_sort = 'last_sign_in' and v_desc then u.last_sign_in_at end desc nulls last,
    case when v_sort = 'created' and not v_desc then p.created_at end asc,
    case when v_sort = 'created' and v_desc then p.created_at end desc,
    p.email asc
  limit p_limit
  offset p_offset;
end;
$$;

comment on function public.list_users(text, uuid, text, text, boolean, integer, integer) is
  'User Management list (kickoff §7.4). Requires users.view. Reads only last_sign_in_at from '
  'auth.users. position is the typed position or, when none, the role name (migration 27).';

revoke all on function public.list_users(text, uuid, text, text, boolean, integer, integer)
  from public, anon;
grant execute on function public.list_users(text, uuid, text, text, boolean, integer, integer)
  to authenticated;


drop function public.get_user_detail(uuid);

create function public.get_user_detail(p_user_id uuid)
returns table (
  id                    uuid,
  email                 text,
  display_name          text,
  status                text,
  must_change_password  boolean,
  temp_password_set_at  timestamptz,
  password_changed_at   timestamptz,
  role_id               uuid,
  role_name             text,
  "position"            text,
  position_follows_role boolean,
  last_sign_in_at       timestamptz,
  created_at            timestamptz,
  created_by_name       text,
  deactivated_at        timestamptz,
  deactivated_by_name   text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('users.view');

  return query
  select
    p.id,
    p.email,
    p.display_name,
    p.status,
    p.must_change_password,
    p.temp_password_set_at,
    p.password_changed_at,
    r.id,
    r.name,
    coalesce(p.position, r.name),
    p.position is null,
    u.last_sign_in_at,
    p.created_at,
    cb.display_name,
    p.deactivated_at,
    db.display_name
  from public.profiles p
  left join public.user_roles ur on ur.user_id = p.id and ur.revoked_at is null
  left join public.roles r       on r.id = ur.role_id
  left join auth.users u         on u.id = p.id
  left join public.profiles cb   on cb.id = p.created_by
  left join public.profiles db   on db.id = p.deactivated_by
  where p.id = p_user_id;
end;
$$;

comment on function public.get_user_detail(uuid) is
  'User detail page (kickoff §7.4). Requires users.view. Reads only last_sign_in_at from '
  'auth.users. position_follows_role is true while no position was typed (migration 27).';

revoke all on function public.get_user_detail(uuid) from public, anon;
grant execute on function public.get_user_detail(uuid) to authenticated;


-- ---------------------------------------------------------------------------------------
-- 7. Suggestions for the Position field: positions already in use and the active role names
-- ---------------------------------------------------------------------------------------
create or replace function public.list_position_suggestions()
returns table ("position" text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null
     or not (private.user_has_permission(v_actor, 'users.create')
             or private.user_has_permission(v_actor, 'users.update')) then
    raise exception 'Not allowed: users.create or users.update is required'
      using errcode = 'insufficient_privilege';
  end if;

  return query
  select s.v
    from (select p.position as v from public.profiles p where p.position is not null
          union
          select r.name from public.roles r where r.is_active) s
   order by lower(s.v)
   limit 200;
end;
$$;

comment on function public.list_position_suggestions() is
  'Suggestions for the Position field (users.create or users.update): typed positions and '
  'active role names (migration 27).';

revoke all on function public.list_position_suggestions() from public, anon;
grant execute on function public.list_position_suggestions() to authenticated;


-- ---------------------------------------------------------------------------------------
-- 8. Change History: a readable detail for position changes
--    (same signature as migrations 17, 19, 21 and 23, plus user.position_changed and the
--    position note on user.role_changed)
-- ---------------------------------------------------------------------------------------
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
      || case when p_changes ? 'position' then '; position moves with the role' else '' end
    when p_action = 'user.profile_updated' then
      (p_changes #>> '{display_name,from}') || ' → ' || (p_changes #>> '{display_name,to}')
    when p_action = 'user.position_changed' then
      coalesce(p_changes #>> '{position,from}', 'None') || ' → '
      || coalesce(p_changes #>> '{position,to}', 'None')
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
    when p_action = 'campaign.created' then
      (p_changes #>> '{code,to}') || ' ' || (p_changes #>> '{name,to}')
    when p_action = 'campaign.updated' then
      'Changed: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(p_changes -> 'changed') x)
    when p_action = 'campaign.submitted' then
      'Sent for approval'
    when p_action = 'campaign.approved' then
      coalesce(p_changes #>> '{note,to}', 'Approved')
    when p_action in ('campaign.rejected', 'campaign.cancelled') then
      'Reason: ' || (p_changes #>> '{note,to}')
    when p_action = 'campaign.closed' then
      'Closed with the post-campaign review'
  end;
$$;

revoke all on function private.audit_detail(text, jsonb) from public, anon, authenticated;
