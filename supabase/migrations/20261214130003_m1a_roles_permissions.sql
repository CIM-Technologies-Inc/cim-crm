-- Migration 3: roles, permissions and the role-permission mapping.
-- See docs/database/erd.md (D4) and docs/database/data-dictionary.md §3-§5.
-- Roles and permissions are data. Code checks permission keys only, never role names.
-- The six roles and seven permissions are seeded in migration 10.

create table public.roles (
  id          uuid        primary key default gen_random_uuid(),
  key         text        not null,
  name        text        not null,
  description text,
  is_active   boolean     not null default true,
  is_system   boolean     not null default true,
  sort_order  smallint    not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint roles_key_key unique (key),
  constraint roles_key_format check (key ~ '^[a-z][a-z0-9_]{1,49}$'),
  constraint roles_name_length check (char_length(btrim(name)) between 1 and 100)
);

comment on table public.roles is
  'System roles. Retire with is_active = false; never delete. Read-only to clients (kickoff §6.2).';

create trigger roles_set_updated_at
  before update on public.roles
  for each row execute function private.set_updated_at();


create table public.permissions (
  id          uuid        primary key default gen_random_uuid(),
  key         text        not null,
  module      text        not null,
  action      text        not null,
  description text        not null,
  created_at  timestamptz not null default now(),

  constraint permissions_key_key unique (key),
  constraint permissions_module_format check (module ~ '^[a-z][a-z_]*$'),
  constraint permissions_action_format check (action ~ '^[a-z][a-z_]*$'),
  constraint permissions_key_matches check (key = module || '.' || action)
);

comment on table public.permissions is
  'Atomic permissions with stable keys (module.action). Later modules add rows by migration.';


create table public.role_permissions (
  role_id       uuid        not null references public.roles (id) on delete restrict,
  permission_id uuid        not null references public.permissions (id) on delete restrict,
  created_at    timestamptz not null default now(),
  created_by    uuid        references public.profiles (id),

  primary key (role_id, permission_id)
);

comment on table public.role_permissions is
  'Which permissions each role grants. Changed by migration only for now (OD-2).';

-- Reverse lookup for the last-administrator check (ERD D5).
create index role_permissions_permission_id_idx on public.role_permissions (permission_id);


-- Row Level Security: deny by default. SELECT policies are added in migration 7.
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;

revoke all on table public.roles, public.permissions, public.role_permissions
  from anon, authenticated;
grant select on table public.roles, public.permissions, public.role_permissions
  to authenticated;
