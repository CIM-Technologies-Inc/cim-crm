-- Migration 4: user-to-role assignments, with history.
-- See docs/database/erd.md (D3) and docs/database/data-dictionary.md §6.
-- A role change = revoke the current row + insert a new one, in one transaction (migration 9).

create table public.user_roles (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references public.profiles (id) on delete restrict,
  role_id     uuid        not null references public.roles (id) on delete restrict,
  assigned_at timestamptz not null default now(),
  assigned_by uuid        references public.profiles (id),
  revoked_at  timestamptz,
  revoked_by  uuid        references public.profiles (id),

  constraint user_roles_revoked_after_assigned
    check (revoked_at is null or revoked_at >= assigned_at),
  constraint user_roles_revoked_pair check ((revoked_at is null) = (revoked_by is null))
);

comment on table public.user_roles is
  'Role assignments with history. revoked_at is null = current. One current role per user (OD-1).';

-- One current role per user. To allow several roles later, change only this index (ERD D3).
create unique index user_roles_one_current_role_idx
  on public.user_roles (user_id)
  where revoked_at is null;

-- A user's history, and "who holds this role" for the last-administrator check.
create index user_roles_user_history_idx on public.user_roles (user_id, assigned_at desc);
create index user_roles_current_by_role_idx on public.user_roles (role_id) where revoked_at is null;

-- Row Level Security: deny by default. SELECT policies are added in migration 7.
alter table public.user_roles enable row level security;

revoke all on table public.user_roles from anon, authenticated;
grant select on table public.user_roles to authenticated;
