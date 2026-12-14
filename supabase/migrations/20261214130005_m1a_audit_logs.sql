-- Migration 5: the change history (audit log). Append-only.
-- See docs/database/erd.md (D11, D12, D14) and docs/database/data-dictionary.md §7.
-- Never stored: passwords, tokens, reset links, Auth metadata, IP addresses (OD-14).

create table public.audit_logs (
  id            uuid        primary key default gen_random_uuid(),
  occurred_at   timestamptz not null default now(),
  actor_type    text        not null,
  actor_id      uuid        references public.profiles (id),
  action        text        not null,
  resource_type text        not null,
  resource_id   uuid,
  summary       text        not null,
  changes       jsonb,
  metadata      jsonb,
  request_id    text,

  constraint audit_logs_actor_type_check
    check (actor_type in ('user', 'system', 'anonymous')),
  constraint audit_logs_actor_consistent
    check ((actor_type = 'user') = (actor_id is not null)),
  constraint audit_logs_action_format
    check (action ~ '^[a-z][a-z_]*\.[a-z][a-z_]*$'),
  constraint audit_logs_resource_type_format
    check (resource_type ~ '^[a-z][a-z_]*$'),
  constraint audit_logs_summary_length
    check (char_length(summary) between 1 and 500),
  constraint audit_logs_request_id_length
    check (request_id is null or char_length(request_id) <= 100)
);

comment on table public.audit_logs is
  'Append-only change history. Generic so later modules can add their own <domain>.<event> actions. '
  'Rows are written only by database functions and cannot be updated or deleted.';
comment on column public.audit_logs.resource_id is
  'No foreign key: later modules log their own resources here.';
comment on column public.audit_logs.changes is
  'Safe before/after values of allow-listed fields: {"field": {"from": ..., "to": ...}}.';

create index audit_logs_occurred_at_idx on public.audit_logs (occurred_at desc);
create index audit_logs_resource_idx on public.audit_logs (resource_type, resource_id, occurred_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, occurred_at desc);
create index audit_logs_action_idx on public.audit_logs (action);


-- Immutability (ERD D11): block UPDATE, DELETE and TRUNCATE for every role, including the
-- service role and the table owner. A future approved retention purge (OD-8) needs its own
-- reviewed migration.
create or replace function private.prevent_audit_log_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only: % is not allowed', tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

revoke all on function private.prevent_audit_log_change() from public, anon, authenticated;

create trigger audit_logs_no_update_delete
  before update or delete on public.audit_logs
  for each row execute function private.prevent_audit_log_change();

create trigger audit_logs_no_truncate
  before truncate on public.audit_logs
  for each statement execute function private.prevent_audit_log_change();


-- Internal writer used by triggers and admin RPCs (migrations 8-9). Not callable by clients.
create or replace function private.write_audit(
  p_actor_type    text,
  p_actor_id      uuid,
  p_action        text,
  p_resource_type text,
  p_resource_id   uuid,
  p_summary       text,
  p_changes       jsonb default null,
  p_metadata      jsonb default null,
  p_request_id    text  default null
)
returns uuid
language sql
set search_path = ''
as $$
  insert into public.audit_logs
    (actor_type, actor_id, action, resource_type, resource_id, summary, changes, metadata, request_id)
  values
    (p_actor_type, p_actor_id, p_action, p_resource_type, p_resource_id, p_summary,
     p_changes, p_metadata, p_request_id)
  returning id;
$$;

revoke all on function private.write_audit(text, uuid, text, text, uuid, text, jsonb, jsonb, text)
  from public, anon, authenticated;


-- The only client-reachable path into audit_logs (data dictionary §8): a signed-in user
-- records an allow-listed sign-in event about themselves. No free-text or metadata is
-- accepted from the client.
create or replace function public.log_audit_event(p_action text, p_request_id text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_summary text;
begin
  if v_user_id is null then
    raise exception 'Not signed in' using errcode = 'insufficient_privilege';
  end if;

  if not exists (select 1 from public.profiles where id = v_user_id) then
    raise exception 'No profile for the current user' using errcode = 'insufficient_privilege';
  end if;

  v_summary := case p_action
    when 'auth.signed_in'               then 'Signed in'
    when 'auth.signed_out'              then 'Signed out'
    when 'auth.session_expired'         then 'Session ended after inactivity'
    when 'auth.password_reset_completed' then 'Password reset completed'
  end;

  if v_summary is null then
    raise exception 'Action % cannot be logged by a client', p_action
      using errcode = 'invalid_parameter_value';
  end if;

  perform private.write_audit(
    'user', v_user_id, p_action, 'user', v_user_id, v_summary,
    null, null, left(p_request_id, 100)
  );
end;
$$;

comment on function public.log_audit_event(text, text) is
  'Lets a signed-in user record an allow-listed sign-in event about themselves.';

-- Clients can only read audit_logs (through the policy in migration 7) and call
-- log_audit_event. No direct INSERT, UPDATE, DELETE or TRUNCATE for any client role.
alter table public.audit_logs enable row level security;

revoke all on table public.audit_logs from anon, authenticated;
revoke insert, update, delete, truncate on table public.audit_logs from service_role;
grant select on table public.audit_logs to authenticated;

revoke all on function public.log_audit_event(text, text) from public, anon;
grant execute on function public.log_audit_event(text, text) to authenticated;
