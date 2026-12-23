-- Migration 25: Change History speed safeguards.
--
-- As the change history grows, two things in list_audit_logs (migration 17, last replaced in
-- migration 23) get slower with every entry: it counted every match to show the total, and
-- it worked out the readable details (audit_detail) for every match, not just the page shown.
--
-- This migration:
--   * stops counting at 1,000 matches. The function finds at most 1,001 matching entries;
--     total_count is then 1,001 when there are more than 1,000 ("1,000+" on screen), and
--     only the first 1,000 can be paged through. Narrowing the dates or filters reaches
--     older ones. The screen opens on the last 30 days, which keeps most searches well
--     under the cap.
--   * works out names and readable details only for the rows on the requested page.
--   * replaces the date index with one in the page's exact sort order (newest first, ties
--     broken by id), so the newest entries are read straight from the index.
--
-- The function's inputs, outputs, permission check and checks on its inputs are unchanged.
-- No new text-search index: the names searched (users, settings, list items, roles,
-- campaigns) live in small tables, not in audit_logs.

drop index if exists public.audit_logs_occurred_at_idx;
create index if not exists audit_logs_occurred_at_id_idx
  on public.audit_logs (occurred_at desc, id desc);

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
    coalesce(tp.display_name, ts.name, ti.name, tr.name, tc.code || ' ' || tc.name),
    (select n from counted)
  from page pg
  join public.audit_logs a on a.id = pg.id
  left join public.profiles ap on ap.id = a.actor_id
  left join public.profiles tp on a.resource_type = 'user' and tp.id = a.resource_id
  left join public.settings ts on a.resource_type = 'setting' and ts.id = a.resource_id
  left join public.list_items ti on a.resource_type = 'list_item' and ti.id = a.resource_id
  left join public.roles tr on a.resource_type = 'role' and tr.id = a.resource_id
  left join public.campaigns tc on a.resource_type = 'campaign' and tc.id = a.resource_id
  order by pg.occurred_at desc, pg.id desc;
end;
$$;

revoke all on function public.list_audit_logs(date, date, text, text, text, text, integer, integer)
  from public, anon;
grant execute on function public.list_audit_logs(date, date, text, text, text, text, integer, integer)
  to authenticated;
