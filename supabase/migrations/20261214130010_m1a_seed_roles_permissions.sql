-- Migration 10: reference data - the six roles, seven permissions, and the Administrator's
-- grants (kickoff §2.3, §6.1; docs/database/permission-matrix.md).
-- Reference data lives in a migration (not seed.sql) because every environment, including
-- live, needs it. Idempotent: safe to re-run.
-- Only the Administrator receives permissions. The other five roles get none until the team
-- approves a matrix (OD-5).

insert into public.roles (key, name, description, sort_order) values
  ('administrator',        'Administrator',        'Manages users, roles, system settings and the change history.', 1),
  ('marketing_manager',    'Marketing Manager',    null, 2),
  ('marketing_staff',      'Marketing Staff',      null, 3),
  ('sales_manager',        'Sales Manager',        null, 4),
  ('sales_representative', 'Sales Representative', null, 5),
  ('management',           'Management',           null, 6)
on conflict (key) do nothing;

insert into public.permissions (key, module, action, description) values
  ('users.view',       'users',      'view',       'See the user list and user details.'),
  ('users.create',     'users',      'create',     'Create user accounts with a temporary password.'),
  ('users.update',     'users',      'update',     'Edit another user''s display name and set a new temporary password.'),
  ('users.deactivate', 'users',      'deactivate', 'Deactivate and reactivate users.'),
  ('roles.view',       'roles',      'view',       'See roles and the permissions each role grants.'),
  ('roles.assign',     'roles',      'assign',     'Change another user''s role.'),
  ('audit_logs.view',  'audit_logs', 'view',       'See the change history for users and access.')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.key = 'administrator'
  and p.key in ('users.view', 'users.create', 'users.update', 'users.deactivate',
                'roles.view', 'roles.assign', 'audit_logs.view')
on conflict (role_id, permission_id) do nothing;
