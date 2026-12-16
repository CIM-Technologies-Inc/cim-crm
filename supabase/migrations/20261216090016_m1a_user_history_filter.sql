-- Migration 16: filter a user's change history (user detail page, kickoff §7.4).
--
-- list_user_history gains p_kind:
--   'all'      every entry about the user;
--   'changes'  changes to the account (user.*: created, role, name, password, status);
--   'sign_ins' sign-in activity (auth.*: signed in/out, session ended, reset email sent).
-- The filter runs in the database so that paging and the total stay correct.
-- The old three-argument version is dropped; nothing else calls it.

drop function public.list_user_history(uuid, integer, integer);

create function public.list_user_history(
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
    case a.action
      when 'user.role_changed' then
        coalesce(rf.name, 'No role') || ' → ' || coalesce(rt.name, a.changes #>> '{role,to}')
      when 'user.profile_updated' then
        (a.changes #>> '{display_name,from}') || ' → ' || (a.changes #>> '{display_name,to}')
    end,
    a.actor_type,
    ap.display_name,
    count(*) over ()
  from public.audit_logs a
  left join public.profiles ap on ap.id = a.actor_id
  left join public.roles rf    on a.action = 'user.role_changed' and rf.key = a.changes #>> '{role,from}'
  left join public.roles rt    on a.action = 'user.role_changed' and rt.key = a.changes #>> '{role,to}'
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

comment on function public.list_user_history(uuid, text, integer, integer) is
  'Change history about one user, newest first, filtered by kind (all, changes, sign_ins). '
  'Requires audit_logs.view.';

revoke all on function public.list_user_history(uuid, text, integer, integer) from public, anon;
grant execute on function public.list_user_history(uuid, text, integer, integer) to authenticated;
