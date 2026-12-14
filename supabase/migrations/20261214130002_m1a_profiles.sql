-- Migration 2: profiles, one per Supabase Auth user.
-- See docs/database/erd.md (D1, D2, D8, D16) and docs/database/data-dictionary.md §2.
-- No password, hash or token columns: Supabase Auth owns identities (kickoff §5.1).

create table public.profiles (
  id                        uuid        primary key references auth.users (id) on delete restrict,
  email                     text        not null,
  display_name              text        not null,
  status                    text        not null default 'active',
  must_change_password      boolean     not null default true,
  password_changed_at       timestamptz,
  temp_password_set_at      timestamptz,
  pending_temp_password_by  uuid        references public.profiles (id),
  pending_temp_password_at  timestamptz,
  deactivated_at            timestamptz,
  deactivated_by            uuid        references public.profiles (id),
  created_at                timestamptz not null default now(),
  created_by                uuid        references public.profiles (id),
  updated_at                timestamptz not null default now(),
  updated_by                uuid        references public.profiles (id),

  constraint profiles_email_key unique (email),
  constraint profiles_email_lowercase check (email = lower(email)),
  constraint profiles_email_length check (char_length(email) <= 254),
  constraint profiles_display_name_length
    check (char_length(btrim(display_name)) between 1 and 100),
  constraint profiles_status_check check (status in ('active', 'deactivated')),
  constraint profiles_deactivation_consistent
    check ((status = 'deactivated') = (deactivated_at is not null)),
  constraint profiles_pending_temp_password_pair
    check ((pending_temp_password_by is null) = (pending_temp_password_at is null)),
  constraint profiles_temp_password_consistent
    check (must_change_password = (temp_password_set_at is not null))
);

comment on table public.profiles is
  'Application profile for each Supabase Auth user (id = auth.users.id). Written only by '
  'auth.users triggers and admin RPCs; clients cannot write it.';
comment on column public.profiles.email is
  'Lowercase copy of the Auth email, kept in sync by trigger (ERD D2).';
comment on column public.profiles.must_change_password is
  'True while the user has a temporary password. Changed only by the auth.users update trigger (ERD D8).';
comment on column public.profiles.temp_password_set_at is
  'When the current temporary password was issued. Expires after private.temporary_password_lifetime() (ERD D16).';
comment on column public.profiles.pending_temp_password_by is
  'Short-lived marker set just before an Administrator resets a temporary password (ERD D8).';

create index profiles_status_idx on public.profiles (status);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- Row Level Security: deny by default. SELECT policies are added in migration 7.
alter table public.profiles enable row level security;

-- Clients may only read (through policies). All writes go through triggers and RPCs.
revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
