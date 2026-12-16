-- Migration 15: the user detail page (kickoff §7.4) and signing out old sessions after an
-- Administrator resets a temporary password.
--
-- 1. get_user_detail: one user's profile, role and last sign-in. Needs users.view. Like
--    list_users, it reads only last_sign_in_at from auth.users.
-- 2. list_user_history: the change history about one user. Needs audit_logs.view. Returns
--    the stored summary plus a short readable detail; never metadata or request ids.
-- 3. Old sessions: Supabase Auth cannot sign out a user by id from the server. Instead, a
--    session that started before the user's current temporary password was set is ended:
--    my_account_state reports it (the proxy ends it on the next request) and the access
--    token hook refuses to refresh it. A first sign-in is never affected: the temporary
--    password is always set before that session starts.


-- ---------------------------------------------------------------------------------------
-- 1. One user
-- ---------------------------------------------------------------------------------------
create or replace function public.get_user_detail(p_user_id uuid)
returns table (
  id                   uuid,
  email                text,
  display_name         text,
  status               text,
  must_change_password boolean,
  temp_password_set_at timestamptz,
  password_changed_at  timestamptz,
  role_id              uuid,
  role_name            text,
  last_sign_in_at      timestamptz,
  created_at           timestamptz,
  created_by_name      text,
  deactivated_at       timestamptz,
  deactivated_by_name  text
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
  'User detail page (kickoff §7.4). Requires users.view. Reads only last_sign_in_at from auth.users.';

revoke all on function public.get_user_detail(uuid) from public, anon;
grant execute on function public.get_user_detail(uuid) to authenticated;


-- ---------------------------------------------------------------------------------------
-- 2. One user's change history
-- ---------------------------------------------------------------------------------------
create or replace function public.list_user_history(
  p_user_id uuid,
  p_limit   integer default 50,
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
begin
  perform private.require_permission('audit_logs.view');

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
  order by a.occurred_at desc, a.id desc
  limit p_limit
  offset p_offset;
end;
$$;

comment on function public.list_user_history(uuid, integer, integer) is
  'Change history about one user, newest first (kickoff §7.4, §7.6). Requires audit_logs.view.';

revoke all on function public.list_user_history(uuid, integer, integer) from public, anon;
grant execute on function public.list_user_history(uuid, integer, integer) to authenticated;


-- ---------------------------------------------------------------------------------------
-- 3. Sessions that started before the current temporary password
-- ---------------------------------------------------------------------------------------
create or replace function private.session_predates_temp_password(
  p_user_id uuid, p_session_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join auth.sessions s on s.id = p_session_id and s.user_id = p.id
    where p.id = p_user_id
      and p.temp_password_set_at is not null
      and s.created_at < p.temp_password_set_at
  );
$$;

revoke all on function private.session_predates_temp_password(uuid, uuid)
  from public, anon, authenticated;

-- my_account_state gains a column, so it is dropped and created again (same grants).
drop function public.my_account_state();

create function public.my_account_state()
returns table (
  status                text,
  must_change_password  boolean,
  temp_password_expired boolean,
  session_superseded    boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.status,
         p.must_change_password,
         private.temporary_password_expired(p.id),
         private.session_predates_temp_password(
           p.id, nullif((select auth.jwt()) ->> 'session_id', '')::uuid)
  from public.profiles p
  where p.id = (select auth.uid());
$$;

comment on function public.my_account_state() is
  'The caller''s own account state, for the proxy. session_superseded: this session started '
  'before the current temporary password was set (an Administrator reset it).';

revoke all on function public.my_account_state() from public, anon;
grant execute on function public.my_account_state() to authenticated;

-- The access token hook (migration 8) also refuses to refresh such a session.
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
  v_session uuid := nullif(event #>> '{claims,session_id}', '')::uuid;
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

  if v_method = 'token_refresh'
     and private.session_predates_temp_password(v_user_id, v_session) then
    return jsonb_build_object('error',
      jsonb_build_object('http_code', 403, 'message', 'session_superseded'));
  end if;

  return event;
end;
$$;

comment on function public.custom_access_token_hook(jsonb) is
  'Supabase Auth custom access token hook (ERD D16). Callable only by supabase_auth_admin.';

revoke all on function public.custom_access_token_hook(jsonb) from public, anon, authenticated;
grant execute on function public.custom_access_token_hook(jsonb) to supabase_auth_admin;
