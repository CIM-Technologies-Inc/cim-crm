-- Migration 20: the Marketing team's roles (OD-5, note C in docs/decisions/open-decisions.md).
--
-- From the Marketing requirements document of 2026-12-21 and the product owner's answers:
--   * adds Marketing Director, Marketing Specialist, Marketing Associate and Marketing Intern;
--   * describes the existing roles and puts all of them in the order shown on screen;
--   * retires Marketing Staff (never deleted; its history stays readable). The migration
--     stops if any user still holds it, so nobody silently loses their role;
--   * Management gets the view permissions of the admin area only (users, roles, change
--     history, settings). The document gives Management "everything", but with today's
--     permissions that would make it a full Administrator; each module adds its own
--     permissions for Management when it is built.
-- Every other new role starts with no permissions. Lists stay Administrator only until
-- OD-45 says whether the Director or Manager maintains them. Idempotent: safe to re-run.

-- Stop before changing anything if a user still holds Marketing Staff.
do $$
begin
  if exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where r.key = 'marketing_staff' and ur.revoked_at is null
  ) then
    raise exception 'Move every user off Marketing Staff before retiring it'
      using errcode = 'check_violation';
  end if;
end
$$;

insert into public.roles (key, name, description, sort_order) values
  ('marketing_director',   'Marketing Director',   null, 3),
  ('marketing_specialist', 'Marketing Specialist', null, 5),
  ('marketing_associate',  'Marketing Associate',  null, 6),
  ('marketing_intern',     'Marketing Intern',     null, 7)
on conflict (key) do nothing;

update public.roles r
set description = v.description,
    sort_order  = v.sort_order
from (values
  ('administrator', 1,
   'Manages users, roles, system settings and the change history.'),
  ('management', 2,
   'Senior management. Sees all marketing data; view only in Administration for now.'),
  ('marketing_director', 3,
   'All marketing data. Gives final approval: campaigns, the marketing plan and deletion requests.'),
  ('marketing_manager', 4,
   'All marketing data. Can edit the marketing plan but cannot approve.'),
  ('marketing_specialist', 5,
   'Marketing dashboard, campaigns, leads, analytics and reports. Cannot delete, download or '
   'copy; no settings; no budgets of campaigns they don''t own.'),
  ('marketing_associate', 6,
   'Marketing dashboard, campaigns, leads, analytics and reports. Cannot delete, download or '
   'copy; no settings; no budgets of campaigns they don''t own.'),
  ('marketing_intern', 7,
   'Adds or imports leads and creates campaigns, subject to the Director''s approval. Sees only '
   'their own campaigns and leads; no budgets; no settings.'),
  ('sales_manager', 8,
   'Leads a Sales team: assigns leads and updates their status. Sales work in Vtiger for now.'),
  ('sales_representative', 9,
   'Works the leads handed to Sales. Sales work in Vtiger for now.'),
  ('marketing_staff', 10,
   'Retired 2026-12-21: replaced by Marketing Specialist and Marketing Associate.')
) as v (key, sort_order, description)
where r.key = v.key
  and (r.description is distinct from v.description or r.sort_order <> v.sort_order);

update public.roles
set is_active = false
where key = 'marketing_staff' and is_active;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.key = 'management'
  and p.key in ('users.view', 'roles.view', 'audit_logs.view', 'settings.view')
on conflict (role_id, permission_id) do nothing;
