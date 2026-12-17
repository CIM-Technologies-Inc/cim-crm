-- Migration 18: end sessions that Supabase Auth has already deleted.
--
-- Found while testing "Reset temporary password" (2026-12-17): when the Auth Admin API sets a
-- new password, Supabase Auth deletes all of that user's sessions. Their access token stays
-- valid for up to an hour, but the session behind it is gone, so migration 15's check (which
-- looks the session up) found nothing and let the old browser through to "Set your password",
-- where saving then failed.
--
-- my_account_state now reports, for the caller's own token:
--   session_superseded  the session (or, if Supabase deleted it, the token) is older than the
--                       user's current temporary password: an administrator reset it
--   session_ended       the session no longer exists for any other reason, for example the
--                       user signed out other browsers after changing their password
-- The proxy ends the session with the matching message. A token without a session id (none
-- is issued that way today) is never flagged.

create or replace function private.session_state(
  p_user_id uuid, p_session_id uuid, p_issued_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  with s as (
    select
      (select ss.created_at from auth.sessions ss
        where ss.id = p_session_id and ss.user_id = p_user_id) as started_at,
      (select p.temp_password_set_at from public.profiles p where p.id = p_user_id) as temp_set_at
  )
  select case
    when p_session_id is null then 'ok'
    when s.temp_set_at is not null
         and coalesce(s.started_at, p_issued_at) < s.temp_set_at then 'superseded'
    when s.started_at is null then 'ended'
    else 'ok'
  end
  from s;
$$;

revoke all on function private.session_state(uuid, uuid, timestamptz)
  from public, anon, authenticated;

-- my_account_state gains a column, so it is dropped and created again (same grants).
drop function public.my_account_state();

create function public.my_account_state()
returns table (
  status                text,
  must_change_password  boolean,
  temp_password_expired boolean,
  session_superseded    boolean,
  session_ended         boolean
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
         st.state = 'ended'
  from public.profiles p
  cross join t
  cross join lateral (select private.session_state(p.id, t.session_id, t.issued_at) as state) st
  where p.id = (select auth.uid());
$$;

comment on function public.my_account_state() is
  'The caller''s own account state, for the proxy. session_superseded: the session or token is '
  'older than the current temporary password (an Administrator reset it). session_ended: '
  'Supabase Auth no longer has this session.';

revoke all on function public.my_account_state() from public, anon;
grant execute on function public.my_account_state() to authenticated;
