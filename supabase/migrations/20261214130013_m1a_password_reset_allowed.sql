-- Migration 13: "Forgot password" for active accounts only (kickoff §7.3).
--
-- Supabase Auth sends a recovery email to any existing account. The kickoff requires that
-- requests for unknown or deactivated accounts send NO email (and show the same message).
-- The Forgot password Server Function asks this function first and only calls Supabase
-- Auth when it returns true.
--
-- Callable ONLY by service_role (the server's secret key), never by browsers: it answers
-- "does an active account with this email exist?", which must not be exposed to visitors.
-- It returns a yes/no answer only, no account data.

create or replace function public.password_reset_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.email = lower(btrim(p_email))
      and p.status = 'active'
  );
$$;

revoke all on function public.password_reset_allowed(text) from public, anon, authenticated;
grant execute on function public.password_reset_allowed(text) to service_role;
