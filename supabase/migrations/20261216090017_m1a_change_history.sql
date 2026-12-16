-- Migration 17: the Change History screen (kickoff §7.6).
--
-- list_audit_logs searches the whole change history inside the database, so it stays quick
-- with thousands of entries (it uses the occurred_at, resource and actor indexes from
-- migration 5). Needs audit_logs.view and checks it itself.
--   p_from, p_to   calendar dates, both included, in the reader's time zone p_tz
--   p_event        null (all), 'changes' (user.*), 'sign_ins' (auth.*), or one action key
--   p_about        part of the name or email of the user the entry is about
--   p_actor        part of the name or email of the user who did it
-- It returns the stored summary and a short readable detail; never metadata or request ids.
--
-- private.audit_detail builds that detail. list_user_history (migration 16) now uses it
-- too, so both screens describe a change the same way.


-- ---------------------------------------------------------------------------------------
-- Readable detail for an entry
-- ---------------------------------------------------------------------------------------
create or replace function private.audit_detail(p_action text, p_changes jsonb)
returns text
language sql
stable
set search_path = ''
as $$
  select case p_action
    when 'user.role_changed' then
      coalesce((select r.name from public.roles r where r.key = p_changes #>> '{role,from}'),
               p_changes #>> '{role,from}', 'No role')
      || ' → ' ||
      coalesce((select r.name from public.roles r where r.key = p_changes #>> '{role,to}'),
               p_changes #>> '{role,to}')
    when 'user.profile_updated' then
      (p_changes #>> '{display_name,from}') || ' → ' || (p_changes #>> '{display_name,to}')
  end;
$$;

revoke all on function private.audit_detail(text, jsonb) from public, anon, authenticated;


-- ---------------------------------------------------------------------------------------
-- One user's history (same signature as migration 16; now uses audit_detail)
-- ---------------------------------------------------------------------------------------
create or replace function public.list_user_history(
  p_user_id uuid,
  p_kind    text    default 'all',
  p_limit   integer default 10,
  p_offset  integer default 0
)
returns table (
  id          uuid,
  occurred_at timestamptz,
  action      text,
  summary     text,
  detail      text,
  actor_type  text,
  actor_name  text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind text := coalesce(p_kind, 'all');
begin
  perform private.require_permission('audit_logs.view');

  if v_kind not in ('all', 'changes', 'sign_ins') then
    raise exception 'Unknown history filter: %', v_kind using errcode = 'invalid_parameter_value';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Page size must be 1 to 100' using errcode = 'invalid_parameter_value';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'Offset must be 0 or more' using errcode = 'invalid_parameter_value';
  end if;

  return query
  select
    a.id,
    a.occurred_at,
    a.action,
    a.summary,
    private.audit_detail(a.action, a.changes),
    a.actor_type,
    ap.display_name,
    count(*) over ()
  from public.audit_logs a
  left join public.profiles ap on ap.id = a.actor_id
  where a.resource_type = 'user'
    and a.resource_id = p_user_id
    and (v_kind = 'all'
         or (v_kind = 'changes'  and a.action like 'user.%')
         or (v_kind = 'sign_ins' and a.action like 'auth.%'))
  order by a.occurred_at desc, a.id desc
  limit p_limit
  offset p_offset;
end;
$$;


-- ---------------------------------------------------------------------------------------
-- The Change History screen
-- ---------------------------------------------------------------------------------------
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
     and v_event not in ('changes', 'sign_ins')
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

  -- Midnight at the start of p_from, and midnight after p_to, in the reader's time zone.
  v_start := p_from::timestamp at time zone v_tz;
  v_end   := (p_to + 1)::timestamp at time zone v_tz;

  -- Searches are a plain "contains": %, _ and \ typed by the user are matched literally.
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
    tp.display_name,
    count(*) over ()
  from public.audit_logs a
  left join public.profiles ap on ap.id = a.actor_id
  left join public.profiles tp on a.resource_type = 'user' and tp.id = a.resource_id
  where (v_start is null or a.occurred_at >= v_start)
    and (v_end is null or a.occurred_at < v_end)
    and (v_event is null
         or (v_event = 'changes'  and a.action like 'user.%')
         or (v_event = 'sign_ins' and a.action like 'auth.%')
         or a.action = v_event)
    and (v_about is null
         or tp.display_name ilike '%' || v_about || '%'
         or tp.email ilike '%' || v_about || '%')
    and (v_actor is null
         or ap.display_name ilike '%' || v_actor || '%'
         or ap.email ilike '%' || v_actor || '%')
  order by a.occurred_at desc, a.id desc
  limit p_limit
  offset p_offset;
end;
$$;

comment on function public.list_audit_logs(date, date, text, text, text, text, integer, integer) is
  'Change History screen (kickoff §7.6): search the change history by date range (in p_tz), '
  'event, the user it is about and who did it. Requires audit_logs.view.';

revoke all on function public.list_audit_logs(date, date, text, text, text, text, integer, integer)
  from public, anon;
grant execute on function public.list_audit_logs(date, date, text, text, text, text, integer, integer)
  to authenticated;
