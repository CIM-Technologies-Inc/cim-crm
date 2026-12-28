-- Migration 32: the Marketing Director keeps the marketing lists; forms pick from them.
--
-- Product owner's decision 2026-12-28 (OD-57, replacing migrations 30 and 31): new list values
-- are no longer typed in on campaign forms, suggested or reviewed. Staff ask the Marketing
-- Director, who adds them on Settings & Lists. Forms still find values as you type, among the
-- values on the list. Values and roles are still retired, never deleted, on screen.
--   * permission  lists.update_marketing (Marketing Director): add, rename, retire and restore
--                 values in Brands, Campaign types, Channels, Industries and Regions.
--                 lists.update (Administrator) still covers every list. lists.review is
--                 removed, from the Administrator, Director and Manager.
--   * removed     add_list_value, keep_list_value, merge_list_value, mark_list_values_distinct,
--                 get_list_review and their helpers; the tables list_item_aliases and
--                 list_item_distinct_pairs; the columns list_items.needs_review and merged_into.
--   * changed     list_lists, list_campaign_options (back to migration 28's columns),
--                 create/update/retire/restore_list_item (same signatures), audit_detail,
--                 list_audit_logs.
--   * history     list_item.deleted and role.deleted read as the name, and list_audit_logs names
--                 a deleted list item or role from that entry: for a one-off data patch that
--                 deletes retired values (product owner 2026-12-28); no function deletes.
-- Change History entries of the removed events stay readable.


-- =======================================================================================
-- 1. Remove the form values and review (migrations 30 and 31)
-- =======================================================================================
drop function public.add_list_value(text, text, boolean, text);
drop function public.keep_list_value(uuid, text);
drop function public.merge_list_value(uuid, uuid, text);
drop function public.mark_list_values_distinct(uuid, uuid, text);
drop function public.get_list_review(text);
drop function private.list_value_matches(text, text, uuid);
drop function private.list_value_likeness(text, text);
drop function private.text_distance(text, text);
drop function private.list_value_stem(text);
drop function private.list_value_key(text);
drop function private.require_list_reviewer();

drop policy "lists: read with lists.review" on public.lists;
drop policy "list_items: read with lists.review" on public.list_items;

drop table public.list_item_distinct_pairs;
drop table public.list_item_aliases;

alter table public.list_items
  drop constraint list_items_merged_into_fk,
  drop constraint list_items_merged_retired,
  drop constraint list_items_merged_not_self,
  drop column merged_into,
  drop column needs_review;

-- list_lists checks lists.review (migration 30); it is replaced below before the key goes.
delete from public.role_permissions
 where permission_id = (select id from public.permissions where key = 'lists.review');
delete from public.permissions where key = 'lists.review';


-- =======================================================================================
-- 2. The permission and who may change which list
-- =======================================================================================
insert into public.permissions (key, module, action, description, label) values
  ('lists.update_marketing', 'lists', 'update_marketing',
   'Add, rename, retire and restore values in Brands, Campaign types, Channels, '
   || 'Industries and Regions.',
   'Edit the marketing lists')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key = 'lists.update_marketing'
where r.key = 'marketing_director'
on conflict do nothing;

-- The lists the campaign forms use and the Marketing Director keeps (replaces
-- list_accepts_form_values from migration 30).
create or replace function private.list_is_marketing(p_list_key text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_list_key in ('brands', 'campaign_types', 'channels', 'industries', 'regions'),
                  false);
$$;

drop function private.list_accepts_form_values(text);

-- The caller, when they may change this list: lists.update for any list, or
-- lists.update_marketing for a marketing list. A null list (an item not found) needs
-- lists.update, so nothing is told to people who could not change it anyway.
create or replace function private.require_list_editor(p_list_key text)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null or not public.current_user_can_act()
     or not (private.user_has_permission(v_actor, 'lists.update')
             or (private.list_is_marketing(p_list_key)
                 and private.user_has_permission(v_actor, 'lists.update_marketing'))) then
    raise exception 'Not allowed: lists.update is required' using errcode = 'insufficient_privilege';
  end if;
  return v_actor;
end;
$$;

revoke all on function private.list_is_marketing(text) from public, anon, authenticated;
revoke all on function private.require_list_editor(text) from public, anon, authenticated;

-- The Director reads the marketing lists like people with settings.view read all of them. The
-- list keys are written out: clients cannot call private functions inside a policy.
create policy "lists: read marketing lists with lists.update_marketing"
  on public.lists for select to authenticated
  using (key in ('brands', 'campaign_types', 'channels', 'industries', 'regions')
         and (select public.has_permission('lists.update_marketing')));

create policy "list_items: read marketing lists with lists.update_marketing"
  on public.list_items for select to authenticated
  using (list_key in ('brands', 'campaign_types', 'channels', 'industries', 'regions')
         and (select public.has_permission('lists.update_marketing')));

-- Same signature as migration 19: every list with settings.view, the marketing lists with
-- lists.update_marketing.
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
declare
  v_actor uuid := (select auth.uid());
  v_all   boolean;
begin
  v_all := v_actor is not null and private.user_has_permission(v_actor, 'settings.view');
  if not v_all and (v_actor is null
                    or not private.user_has_permission(v_actor, 'lists.update_marketing')) then
    raise exception 'Not allowed: settings.view is required' using errcode = 'insufficient_privilege';
  end if;
  return query
  select l.key, l.name, l.description,
         count(i.id) filter (where i.status = 'active'),
         count(i.id) filter (where i.status = 'retired')
  from public.lists l
  left join public.list_items i on i.list_key = l.key
  where v_all or private.list_is_marketing(l.key)
  group by l.key, l.name, l.description, l.sort_order
  order by l.sort_order, l.name;
end;
$$;


-- =======================================================================================
-- 3. Changing list items (same signatures as migration 19)
-- =======================================================================================
create or replace function public.create_list_item(
  p_list_key text, p_name text, p_code text default null, p_request_id text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_list_editor(p_list_key);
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

create or replace function public.update_list_item(
  p_item_id uuid, p_name text, p_code text default null, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := private.require_list_editor(
                      (select i.list_key from public.list_items i where i.id = p_item_id));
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

create or replace function public.retire_list_item(p_item_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.set_list_item_status(
    private.require_list_editor((select i.list_key from public.list_items i where i.id = p_item_id)),
    p_item_id, true, p_request_id);
end;
$$;

create or replace function public.restore_list_item(p_item_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  return private.set_list_item_status(
    private.require_list_editor((select i.list_key from public.list_items i where i.id = p_item_id)),
    p_item_id, false, p_request_id);
end;
$$;


-- =======================================================================================
-- 4. The campaign form's choices: back to migration 28's columns
-- =======================================================================================
drop function public.list_campaign_options();

create function public.list_campaign_options()
returns table (list_key text, id uuid, name text, code text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null
     or not (private.user_has_permission(v_actor, 'campaigns.view')
             or private.user_has_permission(v_actor, 'campaigns.view_own')
             or private.user_has_permission(v_actor, 'campaigns.create')) then
    raise exception 'Not allowed: campaigns.view is required' using errcode = 'insufficient_privilege';
  end if;

  return query
  select i.list_key, i.id, i.name, i.code
  from public.list_items i
  where i.status = 'active'
    and i.list_key in ('brands', 'campaign_types', 'currencies', 'channels', 'industries', 'regions',
                       'expense_categories')
  order by i.list_key, lower(i.name), i.id;
end;
$$;

revoke all on function public.list_campaign_options() from public, anon;
grant execute on function public.list_campaign_options() to authenticated;


-- =======================================================================================
-- 5. Change History wording (same signature as migration 31)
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
      || case when p_changes ? 'needs_review' then ', suggested from a form' else '' end
    when p_action = 'list_item.updated' then
      concat_ws('; ',
        case when p_changes ? 'name' then
          (p_changes #>> '{name,from}') || ' → ' || (p_changes #>> '{name,to}') end,
        case when p_changes ? 'code' then
          'code ' || coalesce(p_changes #>> '{code,from}', 'none') || ' → '
                  || coalesce(p_changes #>> '{code,to}', 'none') end)
    when p_action in ('list_item.retired', 'list_item.restored', 'list_item.kept') then
      p_changes #>> '{name,to}'
    when p_action = 'list_item.deleted' then
      (p_changes #>> '{name,from}') || coalesce(' (' || (p_changes #>> '{code,from}') || ')', '')
    when p_action = 'list_item.merged' then
      (p_changes #>> '{name,from}') || ' merged into ' || (p_changes #>> '{name,to}')
      || '; ' || (p_changes #>> '{campaigns,to}')
      || case when (p_changes #>> '{campaigns,to}') = '1' then ' campaign moved' else ' campaigns moved' end
      || case when coalesce((p_changes #>> '{results,to}')::integer, 0) > 0
              then ', ' || (p_changes #>> '{results,to}') || ' channel results moved' else '' end
    when p_action = 'list_item.marked_distinct' then
      (p_changes #>> '{name,from}') || ' and ' || (p_changes #>> '{name,to}') || ' are not the same'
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
    when p_action = 'role.deleted' then
      p_changes #>> '{name,from}'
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
    when p_action = 'campaign.expense_added' then
      case p_changes #>> '{kind,to}' when 'actual' then 'Actual cost' else 'Committed cost' end
      || ', ' || (p_changes #>> '{category,to}')
    when p_action = 'campaign.expense_paid' then
      'Marked as paid: ' || (p_changes #>> '{category,to}')
    when p_action = 'campaign.expense_voided' then
      (p_changes #>> '{category,to}') || '. Reason: ' || (p_changes #>> '{note,to}')
    when p_action in ('campaign.results_saved', 'campaign.results_removed') then
      (p_changes #>> '{channel,to}') || ', '
      || to_char(((p_changes #>> '{month,to}') || '-01')::date, 'Mon YYYY')
      || coalesce(': ' || (
           select string_agg(
                    k || ' ' || private.campaign_count_text(p_changes #>> array[k, 'from'])
                      || ' → ' || private.campaign_count_text(p_changes #>> array[k, 'to']),
                    '; ' order by o)
             from unnest(array['reach', 'impressions', 'clicks', 'engagements', 'registrations'])
                  with ordinality as f (k, o)
            where p_changes ? k), '')
  end;
$$;

revoke all on function private.audit_detail(text, jsonb) from public, anon, authenticated;


-- Same signature as migration 25. A list item or role deleted by a data patch is named from its
-- deleted entry, so its earlier entries still say what they were about and can be found by name.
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
  -- Matches past this many are not counted or paged; total_count is cap + 1 when there are more.
  c_cap   constant integer := 1000;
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
     and v_event not in ('changes', 'sign_ins', 'settings', 'lists', 'roles', 'campaigns')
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
  with hits as materialized (
    -- At most cap + 1 matches, newest first: enough to page through the first 1,000 and to
    -- know whether there are more.
    select a.id, a.occurred_at
    from public.audit_logs a
    left join public.profiles ap on ap.id = a.actor_id
    left join public.profiles tp on a.resource_type = 'user' and tp.id = a.resource_id
    left join public.settings ts on a.resource_type = 'setting' and ts.id = a.resource_id
    left join public.list_items ti on a.resource_type = 'list_item' and ti.id = a.resource_id
    left join public.roles tr on a.resource_type = 'role' and tr.id = a.resource_id
    left join public.campaigns tc on a.resource_type = 'campaign' and tc.id = a.resource_id
    left join lateral (
      select d.changes #>> '{name,from}' as name
      from public.audit_logs d
      where d.resource_type = a.resource_type and d.resource_id = a.resource_id
        and d.action in ('list_item.deleted', 'role.deleted')
      limit 1
    ) gone on a.resource_type in ('list_item', 'role') and ti.id is null and tr.id is null
    where (v_start is null or a.occurred_at >= v_start)
      and (v_end is null or a.occurred_at < v_end)
      and (v_event is null
           or (v_event = 'changes'   and a.action like 'user.%')
           or (v_event = 'sign_ins'  and a.action like 'auth.%')
           or (v_event = 'settings'  and a.action like 'setting.%')
           or (v_event = 'lists'     and a.action like 'list\_item.%')
           or (v_event = 'roles'     and a.action like 'role.%')
           or (v_event = 'campaigns' and a.action like 'campaign.%')
           or a.action = v_event)
      and (v_about is null
           or tp.display_name ilike '%' || v_about || '%'
           or tp.email ilike '%' || v_about || '%'
           or ts.name ilike '%' || v_about || '%'
           or ti.name ilike '%' || v_about || '%'
           or tr.name ilike '%' || v_about || '%'
           or gone.name ilike '%' || v_about || '%'
           or tc.name ilike '%' || v_about || '%'
           or tc.code ilike '%' || v_about || '%')
      and (v_actor is null
           or ap.display_name ilike '%' || v_actor || '%'
           or ap.email ilike '%' || v_actor || '%')
    order by a.occurred_at desc, a.id desc
    limit c_cap + 1
  ),
  counted as (
    select count(*) as n from hits
  ),
  page as (
    -- The requested page, never past the first 1,000 matches.
    select h.id, h.occurred_at
    from hits h
    order by h.occurred_at desc, h.id desc
    limit greatest(0, least(p_limit, c_cap - p_offset))
    offset p_offset
  )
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
    coalesce(tp.display_name, ts.name, ti.name, tr.name, tc.code || ' ' || tc.name, gone.name),
    (select n from counted)
  from page pg
  join public.audit_logs a on a.id = pg.id
  left join public.profiles ap on ap.id = a.actor_id
  left join public.profiles tp on a.resource_type = 'user' and tp.id = a.resource_id
  left join public.settings ts on a.resource_type = 'setting' and ts.id = a.resource_id
  left join public.list_items ti on a.resource_type = 'list_item' and ti.id = a.resource_id
  left join public.roles tr on a.resource_type = 'role' and tr.id = a.resource_id
  left join public.campaigns tc on a.resource_type = 'campaign' and tc.id = a.resource_id
  left join lateral (
    select d.changes #>> '{name,from}' as name
    from public.audit_logs d
    where d.resource_type = a.resource_type and d.resource_id = a.resource_id
      and d.action in ('list_item.deleted', 'role.deleted')
    limit 1
  ) gone on a.resource_type in ('list_item', 'role') and ti.id is null and tr.id is null
  order by pg.occurred_at desc, pg.id desc;
end;
$$;

revoke all on function public.list_audit_logs(date, date, text, text, text, text, integer, integer)
  from public, anon;
grant execute on function public.list_audit_logs(date, date, text, text, text, text, integer, integer)
  to authenticated;
