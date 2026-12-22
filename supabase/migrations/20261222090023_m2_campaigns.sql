-- Migration 23: Campaigns, first slice (tracker M2-1, M2-2, M2-3).
--
-- Sources: the Marketing requirements of 2026-12-21 (newest), the proposal, and the
-- product owner's decisions of 2026-12-22 (docs/decisions/open-decisions.md OD-48 and the
-- campaign entries):
--   * a campaign has a code (CMP-2026-001), name, brand, campaign type, objective, target
--     audience (text, plus industries and regions), channels, dates, ONE owner, one budget
--     amount with a currency (interim answer to OD-33), and expected results: target leads,
--     MQLs, SQLs, won deals and revenue. No team field (Marketing decided not to use one);
--   * statuses: draft → pending_approval → approved → closed, with reject (back to draft,
--     with a reason) and cancel (with a reason). A draft may be incomplete; submit checks
--     every required field; close needs the post-campaign review;
--   * approval: the Marketing Director (campaigns.approve) approves; the Manager cannot.
--     A campaign whose budget is at or above the Campaign approval threshold setting
--     (default 0 = every campaign) needs approval. A campaign submitted by someone who can
--     approve is approved on submission (decision B);
--   * access: who sees all campaigns or only their own, who sees budgets, who edits,
--     approves and closes are permissions (starting grants below; the Administrator can
--     change them on Roles & Permissions). Clients cannot read the tables directly: every
--     read goes through a function that leaves out budgets the caller may not see.
-- Every change writes a change-history entry ('campaign.*') in the same transaction.
-- Budget amounts are never written to the change history.


-- =======================================================================================
-- Tables
-- =======================================================================================

create table public.campaigns (
  id               uuid          primary key default gen_random_uuid(),
  code             text          not null,
  name             text          not null,
  brand_list       text          not null default 'brands',
  brand_id         uuid,
  type_list        text          not null default 'campaign_types',
  campaign_type_id uuid,
  objective        text,
  target_audience  text,
  start_date       date,
  end_date         date,
  owner_id         uuid          not null references public.profiles (id),
  budget_amount    numeric(14,2),
  currency_list    text          not null default 'currencies',
  currency_id      uuid,
  target_leads     integer,
  target_mqls      integer,
  target_sqls      integer,
  target_won_deals integer,
  target_revenue   numeric(14,2),
  status           text          not null default 'draft',
  submitted_at     timestamptz,
  submitted_by     uuid          references public.profiles (id),
  decided_at       timestamptz,
  decided_by       uuid          references public.profiles (id),
  decision_note    text,
  closed_at        timestamptz,
  closed_by        uuid          references public.profiles (id),
  actual_spend     numeric(14,2),
  actual_leads     integer,
  review_results   text,
  review_learnings text,
  cancelled_at     timestamptz,
  cancelled_by     uuid          references public.profiles (id),
  cancel_reason    text,
  created_at       timestamptz   not null default now(),
  created_by       uuid          not null references public.profiles (id),
  updated_at       timestamptz   not null default now(),
  updated_by       uuid          references public.profiles (id),

  constraint campaigns_code_key unique (code),
  constraint campaigns_code_format check (code ~ '^CMP-[0-9]{4}-[0-9]{3,}$'),
  constraint campaigns_name_check check (name = btrim(name) and char_length(name) between 1 and 200),
  constraint campaigns_brand_list check (brand_list = 'brands'),
  constraint campaigns_type_list check (type_list = 'campaign_types'),
  constraint campaigns_currency_list check (currency_list = 'currencies'),
  constraint campaigns_brand_fk foreign key (brand_list, brand_id)
    references public.list_items (list_key, id),
  constraint campaigns_type_fk foreign key (type_list, campaign_type_id)
    references public.list_items (list_key, id),
  constraint campaigns_currency_fk foreign key (currency_list, currency_id)
    references public.list_items (list_key, id),
  constraint campaigns_objective_length check (char_length(objective) <= 2000),
  constraint campaigns_audience_length check (char_length(target_audience) <= 1000),
  constraint campaigns_dates_order check (end_date >= start_date),
  constraint campaigns_amounts_check check (
    budget_amount >= 0 and target_revenue >= 0 and actual_spend >= 0),
  constraint campaigns_counts_check check (
    target_leads >= 0 and target_mqls >= 0 and target_sqls >= 0 and target_won_deals >= 0
    and actual_leads >= 0),
  constraint campaigns_review_length check (
    char_length(review_results) <= 4000 and char_length(review_learnings) <= 4000),
  constraint campaigns_notes_length check (
    char_length(decision_note) <= 1000 and char_length(cancel_reason) <= 1000),
  constraint campaigns_status_check check (
    status in ('draft', 'pending_approval', 'approved', 'closed', 'cancelled')),
  constraint campaigns_closed_consistent check ((status = 'closed') = (closed_at is not null)),
  constraint campaigns_cancelled_consistent check ((status = 'cancelled') = (cancelled_at is not null))
);

comment on table public.campaigns is
  'Marketing campaigns (tracker M2). Never deleted: closed or cancelled. Read and written only '
  'through the campaign functions (migration 23); clients have no direct access.';
comment on column public.campaigns.budget_amount is
  'One budget amount in currency_id (interim answer to OD-33). Hidden by the read functions '
  'from callers without budget access; never written to the change history.';

create index campaigns_status_idx on public.campaigns (status);
create index campaigns_owner_idx on public.campaigns (owner_id);
create index campaigns_created_by_idx on public.campaigns (created_by);
create index campaigns_created_at_idx on public.campaigns (created_at desc);

create trigger campaigns_set_updated_at
  before update on public.campaigns
  for each row execute function private.set_updated_at();


-- Channels, target industries and target regions of a campaign: items of those lists.
create table public.campaign_list_items (
  campaign_id uuid        not null references public.campaigns (id) on delete restrict,
  list_key    text        not null,
  item_id     uuid        not null,
  created_at  timestamptz not null default now(),

  primary key (campaign_id, list_key, item_id),
  constraint campaign_list_items_list_check check (list_key in ('channels', 'industries', 'regions')),
  constraint campaign_list_items_item_fk foreign key (list_key, item_id)
    references public.list_items (list_key, id)
);

create index campaign_list_items_item_idx on public.campaign_list_items (list_key, item_id);

comment on table public.campaign_list_items is
  'A campaign''s channels, target industries and target regions. The two-column foreign key '
  'refuses an item from the wrong list (ERD D18).';


-- Every status a campaign has had, with who and why.
create table public.campaign_status_changes (
  id          uuid        primary key default gen_random_uuid(),
  campaign_id uuid        not null references public.campaigns (id) on delete restrict,
  from_status text,
  to_status   text        not null,
  note        text,
  changed_by  uuid        references public.profiles (id),
  changed_at  timestamptz not null default clock_timestamp(),

  constraint campaign_status_changes_note_length check (char_length(note) <= 1000)
);

create index campaign_status_changes_campaign_idx
  on public.campaign_status_changes (campaign_id, changed_at);

comment on table public.campaign_status_changes is
  'Status timeline of each campaign (draft, submitted, approved or rejected, closed, cancelled).';

alter table public.campaigns               enable row level security;
alter table public.campaign_list_items     enable row level security;
alter table public.campaign_status_changes enable row level security;

-- No policies and no grants: clients read and write only through the functions below.
revoke all on table public.campaigns, public.campaign_list_items, public.campaign_status_changes
  from anon, authenticated, service_role;


-- =======================================================================================
-- Reference data: permissions and their starting grants, the threshold setting, currencies
-- =======================================================================================

insert into public.permissions (key, module, action, description, label) values
  ('campaigns.view',              'campaigns', 'view',
   'See every campaign.', 'View all campaigns'),
  ('campaigns.view_own',          'campaigns', 'view_own',
   'See only the campaigns they own or created.', 'View own campaigns only'),
  ('campaigns.create',            'campaigns', 'create',
   'Create campaigns, edit their own drafts, submit them, and close or cancel campaigns they created.',
   'Create campaigns'),
  ('campaigns.update',            'campaigns', 'update',
   'Edit any campaign that is not closed or cancelled, and choose its owner.', 'Edit any campaign'),
  ('campaigns.view_budgets',      'campaigns', 'view_budgets',
   'See the budget of every campaign they can see.', 'View all campaign budgets'),
  ('campaigns.manage_own_budget', 'campaigns', 'manage_own_budget',
   'See and set the budget of campaigns they own or created.', 'Set budgets on own campaigns'),
  ('campaigns.approve',           'campaigns', 'approve',
   'Approve or reject campaigns waiting for approval.', 'Approve campaigns'),
  ('campaigns.close',             'campaigns', 'close',
   'Close or cancel any campaign.', 'Close or cancel any campaign')
on conflict (key) do nothing;

-- Starting grants (Marketing requirements, note C of open-decisions; decision C: Management
-- sees all campaigns and budgets but does not edit or approve). Sales roles get none.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values
  ('management',           'campaigns.view'),
  ('management',           'campaigns.view_budgets'),
  ('marketing_director',   'campaigns.view'),
  ('marketing_director',   'campaigns.create'),
  ('marketing_director',   'campaigns.update'),
  ('marketing_director',   'campaigns.view_budgets'),
  ('marketing_director',   'campaigns.manage_own_budget'),
  ('marketing_director',   'campaigns.approve'),
  ('marketing_director',   'campaigns.close'),
  ('marketing_manager',    'campaigns.view'),
  ('marketing_manager',    'campaigns.create'),
  ('marketing_manager',    'campaigns.update'),
  ('marketing_manager',    'campaigns.view_budgets'),
  ('marketing_manager',    'campaigns.manage_own_budget'),
  ('marketing_manager',    'campaigns.close'),
  ('marketing_specialist', 'campaigns.view'),
  ('marketing_specialist', 'campaigns.create'),
  ('marketing_specialist', 'campaigns.manage_own_budget'),
  ('marketing_associate',  'campaigns.view'),
  ('marketing_associate',  'campaigns.create'),
  ('marketing_associate',  'campaigns.manage_own_budget'),
  ('marketing_intern',     'campaigns.view_own'),
  ('marketing_intern',     'campaigns.create')
) as g (role_key, permission_key)
join public.roles r on r.key = g.role_key
join public.permissions p on p.key = g.permission_key
on conflict (role_id, permission_id) do nothing;

insert into public.settings
  (key, name, description, value_type, value, unit, min_value, max_value, sort_order)
values
  ('campaigns.approval_threshold', 'Campaign approval threshold',
   'Campaigns with a budget at or above this amount need the Marketing Director''s approval. '
   '0 means every campaign (OD-48). Compared with the budget amount as entered.',
   'integer', '0', null, 0, 1000000000, 3)
on conflict (key) do nothing;

insert into public.setting_versions (setting_id, value, change_kind)
select s.id, s.value, 'initial'
from public.settings s
where s.key = 'campaigns.approval_threshold'
  and not exists (select 1 from public.setting_versions v where v.setting_id = s.id);

-- The proposal's two budget currencies. Skipped when the list already has the name or code.
insert into public.list_items (list_key, name, code)
select 'currencies', v.name, v.code
from (values ('Philippine Peso', 'PHP'), ('US Dollar', 'USD')) as v (name, code)
where not exists (
  select 1 from public.list_items i
  where i.list_key = 'currencies' and (lower(i.name) = lower(v.name) or lower(i.code) = lower(v.code))
);


-- =======================================================================================
-- Access helpers (not callable by clients)
-- =======================================================================================

create or replace function private.campaign_visible(p_actor uuid, p_owner uuid, p_creator uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.user_has_permission(p_actor, 'campaigns.view')
      or (private.user_has_permission(p_actor, 'campaigns.view_own')
          and p_actor in (p_owner, p_creator));
$$;

create or replace function private.campaign_budget_visible(p_actor uuid, p_owner uuid, p_creator uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.user_has_permission(p_actor, 'campaigns.view_budgets')
      or (private.user_has_permission(p_actor, 'campaigns.manage_own_budget')
          and p_actor in (p_owner, p_creator));
$$;

create or replace function private.campaign_can_set_budget(p_actor uuid, p_owner uuid, p_creator uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select (private.user_has_permission(p_actor, 'campaigns.manage_own_budget')
          and p_actor in (p_owner, p_creator))
      or (private.user_has_permission(p_actor, 'campaigns.update')
          and private.user_has_permission(p_actor, 'campaigns.view_budgets'));
$$;

create or replace function private.campaign_can_edit(p_actor uuid, p_campaign public.campaigns)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case p_campaign.status
    when 'draft' then private.user_has_permission(p_actor, 'campaigns.update')
                   or (private.user_has_permission(p_actor, 'campaigns.create')
                       and p_actor in (p_campaign.owner_id, p_campaign.created_by))
    when 'pending_approval' then private.user_has_permission(p_actor, 'campaigns.update')
    when 'approved' then private.user_has_permission(p_actor, 'campaigns.update')
    else false
  end;
$$;

-- Close or cancel: anyone with campaigns.close, or the campaign's creator (Marketing
-- requirements: "only the creator of the campaign, director and manager can close it").
create or replace function private.campaign_can_end(p_actor uuid, p_campaign public.campaigns)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.user_has_permission(p_actor, 'campaigns.close')
      or (p_actor = p_campaign.created_by
          and private.user_has_permission(p_actor, 'campaigns.create'));
$$;

-- A campaign owner must be an active user whose role can create campaigns.
create or replace function private.can_own_campaigns(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.user_roles ur       on ur.user_id = p.id and ur.revoked_at is null
    join public.roles r             on r.id = ur.role_id and r.is_active
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions pm      on pm.id = rp.permission_id
    where p.id = p_user and p.status = 'active' and pm.key = 'campaigns.create'
  );
$$;

-- Loads a campaign the caller may see, locked for a change. Hidden and missing look the same.
create or replace function private.campaign_for_change(p_actor uuid, p_id uuid)
returns public.campaigns
language plpgsql
set search_path = ''
as $$
declare
  v public.campaigns;
begin
  select * into v from public.campaigns where id = p_id for update;
  if not found or not private.campaign_visible(p_actor, v.owner_id, v.created_by) then
    raise exception 'Campaign not found' using errcode = 'no_data_found';
  end if;
  return v;
end;
$$;


-- =======================================================================================
-- Field parsing and saving (not callable by clients)
-- =======================================================================================

create or replace function private.campaign_text(p_fields jsonb, p_key text, p_max integer)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if p_fields -> p_key is null or jsonb_typeof(p_fields -> p_key) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_fields -> p_key) <> 'string' then
    raise exception 'Invalid value for %', p_key using errcode = 'invalid_parameter_value';
  end if;
  v := nullif(btrim(p_fields ->> p_key), '');
  if char_length(v) > p_max then
    raise exception 'The % can be up to % characters', replace(p_key, '_', ' '), p_max
      using errcode = 'invalid_parameter_value';
  end if;
  return v;
end;
$$;

create or replace function private.campaign_uuid(p_value jsonb, p_key text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_value) <> 'string'
     or (p_value #>> '{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Invalid value for %', p_key using errcode = 'invalid_parameter_value';
  end if;
  return (p_value #>> '{}')::uuid;
end;
$$;

create or replace function private.campaign_date(p_fields jsonb, p_key text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_fields -> p_key is null or jsonb_typeof(p_fields -> p_key) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_fields -> p_key) <> 'string'
     or (p_fields ->> p_key) !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Invalid date for %', replace(p_key, '_', ' ') using errcode = 'invalid_parameter_value';
  end if;
  begin
    return (p_fields ->> p_key)::date;
  exception when others then
    raise exception 'Invalid date for %', replace(p_key, '_', ' ') using errcode = 'invalid_parameter_value';
  end;
end;
$$;

create or replace function private.campaign_count(p_fields jsonb, p_key text)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if p_fields -> p_key is null or jsonb_typeof(p_fields -> p_key) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_fields -> p_key) <> 'number' then
    raise exception 'Invalid number for %', replace(p_key, '_', ' ') using errcode = 'invalid_parameter_value';
  end if;
  v := (p_fields ->> p_key)::numeric;
  if v <> trunc(v) or v < 0 or v > 1000000000 then
    raise exception 'Enter a whole number from 0 to 1,000,000,000 for %', replace(p_key, '_', ' ')
      using errcode = 'invalid_parameter_value';
  end if;
  return v::integer;
end;
$$;

create or replace function private.campaign_money(p_fields jsonb, p_key text)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if p_fields -> p_key is null or jsonb_typeof(p_fields -> p_key) = 'null' then
    return null;
  end if;
  if jsonb_typeof(p_fields -> p_key) <> 'number' then
    raise exception 'Invalid amount for %', replace(p_key, '_', ' ') using errcode = 'invalid_parameter_value';
  end if;
  v := (p_fields ->> p_key)::numeric;
  if v < 0 or v > 999999999999.99 or v <> round(v, 2) then
    raise exception 'Enter an amount from 0 to 999,999,999,999.99, with up to 2 decimals, for %',
      replace(p_key, '_', ' ') using errcode = 'invalid_parameter_value';
  end if;
  return v;
end;
$$;

-- A list item for a campaign field: it must be in that list, and active unless it is the
-- value the campaign already has.
create or replace function private.campaign_list_item(
  p_list text, p_value jsonb, p_key text, p_current uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id uuid := private.campaign_uuid(p_value, p_key);
begin
  if v_id is null or v_id = p_current then
    return v_id;
  end if;
  if not exists (select 1 from public.list_items i
                  where i.id = v_id and i.list_key = p_list and i.status = 'active') then
    raise exception 'Choose an active item from % for %', initcap(replace(p_list, '_', ' ')),
      replace(p_key, '_id', '') using errcode = 'invalid_parameter_value';
  end if;
  return v_id;
end;
$$;

-- Applies the given fields to a campaign and returns the readable names of what changed.
-- Absent keys are left as they are; a key set to null clears the field. Budget fields are
-- left alone when p_can_set_budget is false, and cannot change once a campaign is approved.
create or replace function private.apply_campaign_fields(
  p_actor uuid, p_campaign_id uuid, p_fields jsonb, p_can_set_budget boolean, p_can_set_owner boolean)
returns text[]
language plpgsql
set search_path = ''
as $$
declare
  c         public.campaigns;
  v         public.campaigns;
  v_key     text;
  v_changed text[] := '{}';
  v_list    record;
  v_ids     uuid[];
  v_old     uuid[];
  v_item    jsonb;
  v_known   text[] := array['name', 'brand_id', 'campaign_type_id', 'objective', 'target_audience',
                            'start_date', 'end_date', 'owner_id', 'budget_amount', 'currency_id',
                            'target_leads', 'target_mqls', 'target_sqls', 'target_won_deals',
                            'target_revenue', 'channel_ids', 'industry_ids', 'region_ids'];
begin
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'Invalid campaign fields' using errcode = 'invalid_parameter_value';
  end if;
  for v_key in select jsonb_object_keys(p_fields) loop
    if v_key <> all (v_known) then
      raise exception 'Unknown campaign field: %', v_key using errcode = 'invalid_parameter_value';
    end if;
  end loop;

  select * into c from public.campaigns where id = p_campaign_id;
  v := c;

  if p_fields ? 'name' then
    v.name := private.campaign_text(p_fields, 'name', 200);
    if v.name is null then
      raise exception 'Enter a campaign name' using errcode = 'invalid_parameter_value';
    end if;
  end if;
  if p_fields ? 'brand_id' then
    v.brand_id := private.campaign_list_item('brands', p_fields -> 'brand_id', 'brand_id', c.brand_id);
  end if;
  if p_fields ? 'campaign_type_id' then
    v.campaign_type_id := private.campaign_list_item('campaign_types', p_fields -> 'campaign_type_id',
                                                     'campaign_type_id', c.campaign_type_id);
  end if;
  if p_fields ? 'objective' then
    v.objective := private.campaign_text(p_fields, 'objective', 2000);
  end if;
  if p_fields ? 'target_audience' then
    v.target_audience := private.campaign_text(p_fields, 'target_audience', 1000);
  end if;
  if p_fields ? 'start_date' then
    v.start_date := private.campaign_date(p_fields, 'start_date');
  end if;
  if p_fields ? 'end_date' then
    v.end_date := private.campaign_date(p_fields, 'end_date');
  end if;
  if v.end_date < v.start_date then
    raise exception 'The end date is before the start date' using errcode = 'invalid_parameter_value';
  end if;
  if p_fields ? 'owner_id' then
    v.owner_id := private.campaign_uuid(p_fields -> 'owner_id', 'owner_id');
    if v.owner_id is null then
      raise exception 'Choose an owner' using errcode = 'invalid_parameter_value';
    end if;
    if v.owner_id <> c.owner_id then
      if not p_can_set_owner then
        raise exception 'Not allowed: campaigns.update is required to choose another owner'
          using errcode = 'insufficient_privilege';
      end if;
      if not private.can_own_campaigns(v.owner_id) then
        raise exception 'The owner must be an active user whose role can create campaigns'
          using errcode = 'invalid_parameter_value';
      end if;
    end if;
  end if;
  if p_can_set_budget then
    if p_fields ? 'budget_amount' then
      v.budget_amount := private.campaign_money(p_fields, 'budget_amount');
    end if;
    if p_fields ? 'currency_id' then
      v.currency_id := private.campaign_list_item('currencies', p_fields -> 'currency_id',
                                                  'currency_id', c.currency_id);
    end if;
    if c.status = 'approved'
       and (v.budget_amount is distinct from c.budget_amount or v.currency_id is distinct from c.currency_id) then
      raise exception 'The budget can''t change after the campaign is approved'
        using errcode = 'invalid_parameter_value';
    end if;
  end if;
  if p_fields ? 'target_leads' then v.target_leads := private.campaign_count(p_fields, 'target_leads'); end if;
  if p_fields ? 'target_mqls' then v.target_mqls := private.campaign_count(p_fields, 'target_mqls'); end if;
  if p_fields ? 'target_sqls' then v.target_sqls := private.campaign_count(p_fields, 'target_sqls'); end if;
  if p_fields ? 'target_won_deals' then v.target_won_deals := private.campaign_count(p_fields, 'target_won_deals'); end if;
  if p_fields ? 'target_revenue' then v.target_revenue := private.campaign_money(p_fields, 'target_revenue'); end if;

  if v.name is distinct from c.name then v_changed := array_append(v_changed, 'name'::text); end if;
  if v.brand_id is distinct from c.brand_id then v_changed := array_append(v_changed, 'brand'::text); end if;
  if v.campaign_type_id is distinct from c.campaign_type_id then v_changed := array_append(v_changed, 'campaign type'::text); end if;
  if v.objective is distinct from c.objective then v_changed := array_append(v_changed, 'objective'::text); end if;
  if v.target_audience is distinct from c.target_audience then v_changed := array_append(v_changed, 'target audience'::text); end if;
  if v.start_date is distinct from c.start_date or v.end_date is distinct from c.end_date then
    v_changed := array_append(v_changed, 'dates'::text);
  end if;
  if v.owner_id is distinct from c.owner_id then v_changed := array_append(v_changed, 'owner'::text); end if;
  if v.budget_amount is distinct from c.budget_amount or v.currency_id is distinct from c.currency_id then
    v_changed := array_append(v_changed, 'budget'::text);
  end if;
  if (v.target_leads, v.target_mqls, v.target_sqls, v.target_won_deals, v.target_revenue)
     is distinct from (c.target_leads, c.target_mqls, c.target_sqls, c.target_won_deals, c.target_revenue) then
    v_changed := array_append(v_changed, 'expected results'::text);
  end if;

  if v_changed <> '{}' then
    update public.campaigns set
      name = v.name, brand_id = v.brand_id, campaign_type_id = v.campaign_type_id,
      objective = v.objective, target_audience = v.target_audience,
      start_date = v.start_date, end_date = v.end_date, owner_id = v.owner_id,
      budget_amount = v.budget_amount, currency_id = v.currency_id,
      target_leads = v.target_leads, target_mqls = v.target_mqls, target_sqls = v.target_sqls,
      target_won_deals = v.target_won_deals, target_revenue = v.target_revenue,
      updated_by = p_actor
    where id = p_campaign_id;
  end if;

  -- Channels, industries and regions: the given list replaces the current one.
  for v_list in select * from (values ('channel_ids', 'channels'), ('industry_ids', 'industries'),
                                      ('region_ids', 'regions')) as l (field, list_key) loop
    continue when not p_fields ? v_list.field;
    if jsonb_typeof(p_fields -> v_list.field) not in ('array', 'null') then
      raise exception 'Invalid value for %', v_list.field using errcode = 'invalid_parameter_value';
    end if;
    select coalesce(array_agg(item_id order by item_id), '{}') into v_old
      from public.campaign_list_items where campaign_id = p_campaign_id and list_key = v_list.list_key;
    v_ids := '{}';
    for v_item in select * from jsonb_array_elements(coalesce(p_fields -> v_list.field, '[]'::jsonb)) loop
      if jsonb_typeof(v_item) <> 'string' then
        raise exception 'Invalid value for %', v_list.field using errcode = 'invalid_parameter_value';
      end if;
      v_ids := v_ids || private.campaign_list_item(
        v_list.list_key, v_item, v_list.field,
        case when private.campaign_uuid(v_item, v_list.field) = any (v_old)
             then private.campaign_uuid(v_item, v_list.field) end);
    end loop;
    select coalesce(array_agg(distinct x order by x), '{}') into v_ids from unnest(v_ids) x;
    if v_ids is distinct from v_old then
      delete from public.campaign_list_items
       where campaign_id = p_campaign_id and list_key = v_list.list_key and item_id <> all (v_ids);
      insert into public.campaign_list_items (campaign_id, list_key, item_id)
      select p_campaign_id, v_list.list_key, x from unnest(v_ids) x
      on conflict do nothing;
      v_changed := array_append(v_changed, v_list.list_key::text);
      update public.campaigns set updated_by = p_actor where id = p_campaign_id;
    end if;
  end loop;

  return v_changed;
end;
$$;

-- The status timeline row and the matching change-history entry.
create or replace function private.record_campaign_status(
  p_actor uuid, p_campaign public.campaigns, p_from text, p_to text, p_note text,
  p_action text, p_request_id text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.campaign_status_changes (campaign_id, from_status, to_status, note, changed_by)
  values (p_campaign.id, p_from, p_to, p_note, p_actor);
  perform private.write_audit(
    'user', p_actor, p_action, 'campaign', p_campaign.id,
    initcap(replace(split_part(p_action, '.', 2), '_', ' ')) || ': ' || p_campaign.code || ' ' || p_campaign.name,
    jsonb_build_object('status', jsonb_build_object('from', p_from, 'to', p_to))
      || case when p_note is null then '{}'::jsonb
              else jsonb_build_object('note', jsonb_build_object('from', null, 'to', p_note)) end,
    null, left(p_request_id, 100));
end;
$$;

revoke all on function private.campaign_visible(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.campaign_budget_visible(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.campaign_can_set_budget(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function private.campaign_can_edit(uuid, public.campaigns) from public, anon, authenticated;
revoke all on function private.campaign_can_end(uuid, public.campaigns) from public, anon, authenticated;
revoke all on function private.can_own_campaigns(uuid) from public, anon, authenticated;
revoke all on function private.campaign_for_change(uuid, uuid) from public, anon, authenticated;
revoke all on function private.campaign_text(jsonb, text, integer) from public, anon, authenticated;
revoke all on function private.campaign_uuid(jsonb, text) from public, anon, authenticated;
revoke all on function private.campaign_date(jsonb, text) from public, anon, authenticated;
revoke all on function private.campaign_count(jsonb, text) from public, anon, authenticated;
revoke all on function private.campaign_money(jsonb, text) from public, anon, authenticated;
revoke all on function private.campaign_list_item(text, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function private.apply_campaign_fields(uuid, uuid, jsonb, boolean, boolean)
  from public, anon, authenticated;
revoke all on function private.record_campaign_status(uuid, public.campaigns, text, text, text, text, text)
  from public, anon, authenticated;


-- =======================================================================================
-- Campaign functions
-- =======================================================================================

-- Creates a draft owned by the caller (or another owner, with campaigns.update). Returns its id.
create or replace function public.create_campaign(p_fields jsonb, p_request_id text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('campaigns.create');
  v_year  text := to_char(now() at time zone 'Asia/Manila', 'YYYY');
  v_next  integer;
  v_id    uuid;
  c       public.campaigns;
begin
  if p_fields is null or jsonb_typeof(p_fields) <> 'object'
     or private.campaign_text(p_fields, 'name', 200) is null then
    raise exception 'Enter a campaign name' using errcode = 'invalid_parameter_value';
  end if;

  perform pg_advisory_xact_lock(hashtext('crm.campaign_code'));
  select coalesce(max(substring(code from 10)::integer), 0) + 1 into v_next
    from public.campaigns where code like 'CMP-' || v_year || '-%';

  insert into public.campaigns (code, name, owner_id, created_by, updated_by)
  values ('CMP-' || v_year || '-' || lpad(v_next::text, 3, '0'),
          private.campaign_text(p_fields, 'name', 200), v_actor, v_actor, v_actor)
  returning id into v_id;

  perform private.apply_campaign_fields(
    v_actor, v_id, p_fields,
    private.campaign_can_set_budget(v_actor, v_actor, v_actor),
    private.user_has_permission(v_actor, 'campaigns.update'));

  select * into c from public.campaigns where id = v_id;
  insert into public.campaign_status_changes (campaign_id, from_status, to_status, changed_by)
  values (v_id, null, 'draft', v_actor);
  perform private.write_audit(
    'user', v_actor, 'campaign.created', 'campaign', v_id,
    'Campaign created: ' || c.code || ' ' || c.name,
    jsonb_build_object('code', jsonb_build_object('from', null, 'to', c.code),
                       'name', jsonb_build_object('from', null, 'to', c.name)),
    null, left(p_request_id, 100));
  return v_id;
end;
$$;

-- Changes a campaign. p_version is its updated_at as the screen read it; a save based on an
-- older version is refused (40001). Returns false when nothing changed.
create or replace function public.update_campaign(
  p_campaign_id uuid, p_fields jsonb, p_version timestamptz, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := (select auth.uid());
  c         public.campaigns;
  v_changed text[];
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  c := private.campaign_for_change(v_actor, p_campaign_id);
  if not private.campaign_can_edit(v_actor, c) then
    raise exception 'Not allowed to change this campaign' using errcode = 'insufficient_privilege';
  end if;
  if p_version is null or p_version <> c.updated_at then
    raise exception 'This campaign was changed by someone else' using errcode = 'serialization_failure';
  end if;

  v_changed := private.apply_campaign_fields(
    v_actor, p_campaign_id, p_fields,
    private.campaign_can_set_budget(v_actor, c.owner_id, c.created_by),
    private.user_has_permission(v_actor, 'campaigns.update'));
  if v_changed = '{}' then
    return false;
  end if;

  perform private.write_audit(
    'user', v_actor, 'campaign.updated', 'campaign', p_campaign_id,
    'Campaign changed: ' || c.code || ' ' || c.name,
    jsonb_build_object('changed', to_jsonb(v_changed)),
    null, left(p_request_id, 100));
  return true;
end;
$$;

-- Sends a draft for approval, after checking every required field. Approved on submission
-- when the submitter can approve campaigns, or when the budget is below the threshold.
create or replace function public.submit_campaign(p_campaign_id uuid, p_request_id text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor     uuid := (select auth.uid());
  c           public.campaigns;
  v_missing   text[] := '{}';
  v_budget    boolean;
  v_threshold integer := private.setting_integer('campaigns.approval_threshold', 0);
  v_auto      text;
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  c := private.campaign_for_change(v_actor, p_campaign_id);
  if c.status <> 'draft' then
    raise exception 'Only a draft can be submitted' using errcode = 'invalid_parameter_value';
  end if;
  if not private.campaign_can_edit(v_actor, c) then
    raise exception 'Not allowed to submit this campaign' using errcode = 'insufficient_privilege';
  end if;

  v_budget := private.campaign_can_set_budget(v_actor, c.owner_id, c.created_by);
  if c.brand_id is null then v_missing := array_append(v_missing, 'brand'::text); end if;
  if c.objective is null then v_missing := array_append(v_missing, 'objective'::text); end if;
  if c.target_audience is null then v_missing := array_append(v_missing, 'target audience'::text); end if;
  if not exists (select 1 from public.campaign_list_items
                  where campaign_id = c.id and list_key = 'channels') then
    v_missing := array_append(v_missing, 'channels'::text);
  end if;
  if c.start_date is null or c.end_date is null then v_missing := array_append(v_missing, 'dates'::text); end if;
  if v_budget and (c.budget_amount is null or c.currency_id is null) then
    v_missing := array_append(v_missing, 'budget'::text);
  end if;
  if c.target_leads is null or c.target_mqls is null or c.target_sqls is null
     or c.target_won_deals is null or c.target_revenue is null then
    v_missing := array_append(v_missing, 'expected results'::text);
  end if;
  if v_missing <> '{}' then
    raise exception 'Complete these before submitting: %', array_to_string(v_missing, ', ')
      using errcode = 'invalid_parameter_value';
  end if;

  if private.user_has_permission(v_actor, 'campaigns.approve') then
    v_auto := 'Approved on submission: submitted by someone who can approve campaigns';
  elsif c.budget_amount is not null and c.budget_amount < v_threshold then
    v_auto := 'Approved on submission: budget below the approval threshold of ' || v_threshold;
  end if;

  update public.campaigns
     set status       = case when v_auto is null then 'pending_approval' else 'approved' end,
         submitted_at = now(), submitted_by = v_actor,
         decided_at   = case when v_auto is null then null else now() end,
         decided_by   = case when v_auto is not null and private.user_has_permission(v_actor, 'campaigns.approve')
                             then v_actor end,
         decision_note = v_auto,
         updated_by   = v_actor
   where id = c.id;

  perform private.record_campaign_status(v_actor, c, 'draft', 'pending_approval', null,
                                         'campaign.submitted', p_request_id);
  if v_auto is not null then
    perform private.record_campaign_status(v_actor, c, 'pending_approval', 'approved', v_auto,
                                           'campaign.approved', p_request_id);
    return 'approved';
  end if;
  return 'pending_approval';
end;
$$;

-- Approve (p_approve = true) or reject a campaign waiting for approval. A rejection needs a
-- reason and sends the campaign back to draft.
create or replace function public.decide_campaign(
  p_campaign_id uuid, p_approve boolean, p_note text default null, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('campaigns.approve');
  c       public.campaigns;
  v_note  text := nullif(btrim(coalesce(p_note, '')), '');
begin
  c := private.campaign_for_change(v_actor, p_campaign_id);
  if c.status <> 'pending_approval' then
    raise exception 'This campaign is not waiting for approval' using errcode = 'invalid_parameter_value';
  end if;
  if p_approve is null then
    raise exception 'Approve or reject' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_note) > 1000 then
    raise exception 'The note can be up to 1000 characters' using errcode = 'invalid_parameter_value';
  end if;
  if p_approve and (c.budget_amount is null or c.currency_id is null) then
    raise exception 'Set a budget before approving' using errcode = 'invalid_parameter_value';
  end if;
  if not p_approve and v_note is null then
    raise exception 'Enter a reason for the rejection' using errcode = 'invalid_parameter_value';
  end if;

  update public.campaigns
     set status = case when p_approve then 'approved' else 'draft' end,
         decided_at = now(), decided_by = v_actor, decision_note = v_note, updated_by = v_actor
   where id = c.id;
  perform private.record_campaign_status(
    v_actor, c, 'pending_approval', case when p_approve then 'approved' else 'draft' end, v_note,
    case when p_approve then 'campaign.approved' else 'campaign.rejected' end, p_request_id);
  return true;
end;
$$;

-- Closes an approved campaign with its post-campaign review: actual leads, results and
-- learnings, and the actual spend when the caller can see the budget.
create or replace function public.close_campaign(
  p_campaign_id uuid, p_review jsonb, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := (select auth.uid());
  c          public.campaigns;
  v_spend    numeric;
  v_leads    integer;
  v_results  text;
  v_learning text;
  v_missing  text[] := '{}';
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  c := private.campaign_for_change(v_actor, p_campaign_id);
  if c.status <> 'approved' then
    raise exception 'Only an approved campaign can be closed' using errcode = 'invalid_parameter_value';
  end if;
  if not private.campaign_can_end(v_actor, c) then
    raise exception 'Not allowed to close this campaign' using errcode = 'insufficient_privilege';
  end if;
  if p_review is null or jsonb_typeof(p_review) <> 'object' then
    raise exception 'Invalid review' using errcode = 'invalid_parameter_value';
  end if;

  v_leads := private.campaign_count(p_review, 'actual_leads');
  v_results := private.campaign_text(p_review, 'results', 4000);
  v_learning := private.campaign_text(p_review, 'learnings', 4000);
  if private.campaign_budget_visible(v_actor, c.owner_id, c.created_by) then
    v_spend := private.campaign_money(p_review, 'actual_spend');
    if v_spend is null then v_missing := array_append(v_missing, 'actual spend'::text); end if;
  end if;
  if v_leads is null then v_missing := array_append(v_missing, 'actual leads'::text); end if;
  if v_results is null then v_missing := array_append(v_missing, 'results'::text); end if;
  if v_learning is null then v_missing := array_append(v_missing, 'learnings'::text); end if;
  if v_missing <> '{}' then
    raise exception 'Complete the post-campaign review: %', array_to_string(v_missing, ', ')
      using errcode = 'invalid_parameter_value';
  end if;

  update public.campaigns
     set status = 'closed', closed_at = now(), closed_by = v_actor,
         actual_spend = v_spend, actual_leads = v_leads,
         review_results = v_results, review_learnings = v_learning, updated_by = v_actor
   where id = c.id;
  perform private.record_campaign_status(v_actor, c, 'approved', 'closed', null,
                                         'campaign.closed', p_request_id);
  return true;
end;
$$;

-- Cancels a draft, pending or approved campaign, with a reason.
create or replace function public.cancel_campaign(
  p_campaign_id uuid, p_reason text, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := (select auth.uid());
  c        public.campaigns;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  c := private.campaign_for_change(v_actor, p_campaign_id);
  if c.status not in ('draft', 'pending_approval', 'approved') then
    raise exception 'This campaign is already closed or cancelled' using errcode = 'invalid_parameter_value';
  end if;
  if not private.campaign_can_end(v_actor, c) then
    raise exception 'Not allowed to cancel this campaign' using errcode = 'insufficient_privilege';
  end if;
  if v_reason is null then
    raise exception 'Enter a reason for cancelling' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_reason) > 1000 then
    raise exception 'The reason can be up to 1000 characters' using errcode = 'invalid_parameter_value';
  end if;

  update public.campaigns
     set status = 'cancelled', cancelled_at = now(), cancelled_by = v_actor,
         cancel_reason = v_reason, updated_by = v_actor
   where id = c.id;
  perform private.record_campaign_status(v_actor, c, c.status, 'cancelled', v_reason,
                                         'campaign.cancelled', p_request_id);
  return true;
end;
$$;


-- =======================================================================================
-- Reading campaigns
-- =======================================================================================

-- The campaign list: only campaigns the caller may see, budgets only where allowed.
create or replace function public.list_campaigns(
  p_search           text    default null,
  p_status           text    default null,
  p_brand_id         uuid    default null,
  p_owner_id         uuid    default null,
  p_waiting_for_me   boolean default false,
  p_limit            integer default 25,
  p_offset           integer default 0
)
returns table (
  id             uuid,
  code           text,
  name           text,
  status         text,
  brand_name     text,
  type_name      text,
  owner_id       uuid,
  owner_name     text,
  start_date     date,
  end_date       date,
  budget_visible boolean,
  budget_amount  numeric,
  currency_code  text,
  updated_at     timestamptz,
  total_count    bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := (select auth.uid());
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if v_actor is null
     or not (private.user_has_permission(v_actor, 'campaigns.view')
             or private.user_has_permission(v_actor, 'campaigns.view_own')) then
    raise exception 'Not allowed: campaigns.view is required' using errcode = 'insufficient_privilege';
  end if;
  if p_status is not null
     and p_status not in ('draft', 'pending_approval', 'approved', 'closed', 'cancelled') then
    raise exception 'Unknown status: %', p_status using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_search) > 100 then
    raise exception 'Search text is too long' using errcode = 'invalid_parameter_value';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Page size must be 1 to 100' using errcode = 'invalid_parameter_value';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'Offset must be 0 or more' using errcode = 'invalid_parameter_value';
  end if;
  v_search := replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_');

  return query
  select c.id, c.code, c.name, c.status, b.name, t.name, c.owner_id, o.display_name,
         c.start_date, c.end_date, bv.visible,
         case when bv.visible then c.budget_amount end,
         case when bv.visible then cur.code end,
         c.updated_at,
         count(*) over ()
  from public.campaigns c
  cross join lateral (select private.campaign_budget_visible(v_actor, c.owner_id, c.created_by) as visible) bv
  left join public.list_items b   on b.id = c.brand_id
  left join public.list_items t   on t.id = c.campaign_type_id
  left join public.list_items cur on cur.id = c.currency_id
  left join public.profiles o     on o.id = c.owner_id
  where private.campaign_visible(v_actor, c.owner_id, c.created_by)
    and (p_status is null or c.status = p_status)
    and (p_brand_id is null or c.brand_id = p_brand_id)
    and (p_owner_id is null or c.owner_id = p_owner_id)
    and (not coalesce(p_waiting_for_me, false)
         or (c.status = 'pending_approval' and private.user_has_permission(v_actor, 'campaigns.approve')))
    and (v_search is null or c.name ilike '%' || v_search || '%' or c.code ilike '%' || v_search || '%')
  order by c.created_at desc, c.id desc
  limit p_limit
  offset p_offset;
end;
$$;

-- One campaign with its lists, status timeline and what the caller may do with it.
create or replace function public.get_campaign(p_campaign_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  c       public.campaigns;
  v_see   boolean;
  v_set   boolean;
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  select * into c from public.campaigns where id = p_campaign_id;
  if not found or not private.campaign_visible(v_actor, c.owner_id, c.created_by) then
    raise exception 'Campaign not found' using errcode = 'no_data_found';
  end if;
  v_see := private.campaign_budget_visible(v_actor, c.owner_id, c.created_by);
  v_set := private.campaign_can_set_budget(v_actor, c.owner_id, c.created_by);

  return jsonb_build_object(
    'id', c.id, 'code', c.code, 'name', c.name, 'status', c.status,
    'brand', (select jsonb_build_object('id', i.id, 'name', i.name) from public.list_items i where i.id = c.brand_id),
    'campaign_type', (select jsonb_build_object('id', i.id, 'name', i.name) from public.list_items i where i.id = c.campaign_type_id),
    'objective', c.objective, 'target_audience', c.target_audience,
    'start_date', c.start_date, 'end_date', c.end_date,
    'owner', (select jsonb_build_object('id', p.id, 'name', p.display_name) from public.profiles p where p.id = c.owner_id),
    'created_by', (select jsonb_build_object('id', p.id, 'name', p.display_name) from public.profiles p where p.id = c.created_by),
    'created_at', c.created_at, 'updated_at', c.updated_at,
    'budget_visible', v_see,
    'budget_amount', case when v_see then c.budget_amount end,
    'currency', case when v_see then (select jsonb_build_object('id', i.id, 'name', i.name, 'code', i.code)
                                        from public.list_items i where i.id = c.currency_id) end,
    'target_leads', c.target_leads, 'target_mqls', c.target_mqls, 'target_sqls', c.target_sqls,
    'target_won_deals', c.target_won_deals, 'target_revenue', c.target_revenue,
    'channels', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name) order by i.name)
                            from public.campaign_list_items l join public.list_items i on i.id = l.item_id
                           where l.campaign_id = c.id and l.list_key = 'channels'), '[]'),
    'industries', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name) order by i.name)
                              from public.campaign_list_items l join public.list_items i on i.id = l.item_id
                             where l.campaign_id = c.id and l.list_key = 'industries'), '[]'),
    'regions', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name) order by i.name)
                           from public.campaign_list_items l join public.list_items i on i.id = l.item_id
                          where l.campaign_id = c.id and l.list_key = 'regions'), '[]'),
    'decision_note', c.decision_note,
    'review', case when c.status = 'closed' then jsonb_build_object(
                'actual_spend', case when v_see then c.actual_spend end,
                'actual_leads', c.actual_leads, 'results', c.review_results,
                'learnings', c.review_learnings) end,
    'cancel_reason', c.cancel_reason,
    'history', coalesce((select jsonb_agg(jsonb_build_object(
                           'from', h.from_status, 'to', h.to_status, 'note', h.note,
                           'by', p.display_name, 'at', h.changed_at) order by h.changed_at, h.id)
                           from public.campaign_status_changes h
                           left join public.profiles p on p.id = h.changed_by
                          where h.campaign_id = c.id), '[]'),
    'can', jsonb_build_object(
      'edit', private.campaign_can_edit(v_actor, c),
      'submit', c.status = 'draft' and private.campaign_can_edit(v_actor, c),
      'decide', c.status = 'pending_approval' and private.user_has_permission(v_actor, 'campaigns.approve'),
      'close', c.status = 'approved' and private.campaign_can_end(v_actor, c),
      'cancel', c.status in ('draft', 'pending_approval', 'approved') and private.campaign_can_end(v_actor, c),
      'set_budget', v_set and c.status in ('draft', 'pending_approval'),
      'change_owner', private.user_has_permission(v_actor, 'campaigns.update'))
  );
end;
$$;

-- People who can own a campaign, for the owner picker (campaigns.update).
create or replace function public.list_campaign_owners()
returns table (id uuid, display_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission('campaigns.update');
  return query
  select p.id, p.display_name from public.profiles p
  where private.can_own_campaigns(p.id)
  order by lower(p.display_name), p.id;
end;
$$;


-- =======================================================================================
-- Change history: readable details for campaign events, and the Campaigns filter
-- =======================================================================================

-- Same as migration 21, plus the campaign events.
create or replace function private.audit_detail(p_action text, p_changes jsonb)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_action = 'user.role_changed' then
      coalesce((select r.name from public.roles r where r.key = p_changes #>> '{role,from}'),
               p_changes #>> '{role,from}', 'No role')
      || ' → ' ||
      coalesce((select r.name from public.roles r where r.key = p_changes #>> '{role,to}'),
               p_changes #>> '{role,to}')
    when p_action = 'user.profile_updated' then
      (p_changes #>> '{display_name,from}') || ' → ' || (p_changes #>> '{display_name,to}')
    when p_action in ('setting.changed', 'setting.restored') then
      (p_changes #>> '{value,from}') || ' → ' || (p_changes #>> '{value,to}')
    when p_action = 'list_item.created' then
      (p_changes #>> '{name,to}') || coalesce(' (' || (p_changes #>> '{code,to}') || ')', '')
    when p_action = 'list_item.updated' then
      concat_ws('; ',
        case when p_changes ? 'name' then
          (p_changes #>> '{name,from}') || ' → ' || (p_changes #>> '{name,to}') end,
        case when p_changes ? 'code' then
          'code ' || coalesce(p_changes #>> '{code,from}', 'none') || ' → '
                  || coalesce(p_changes #>> '{code,to}', 'none') end)
    when p_action in ('list_item.retired', 'list_item.restored') then
      p_changes #>> '{name,to}'
    when p_action = 'role.created' then
      (p_changes #>> '{name,to}')
      || coalesce(', copied from ' || (p_changes #>> '{copied_from,to}'), '')
    when p_action = 'role.updated' then
      concat_ws('; ',
        case when p_changes ? 'name' then
          (p_changes #>> '{name,from}') || ' → ' || (p_changes #>> '{name,to}') end,
        case when p_changes ? 'description' then 'description changed' end)
    when p_action in ('role.permissions_changed', 'role.permissions_restored') then
      coalesce(nullif(concat_ws('; ',
        'Added: ' || private.permission_labels(
          (select jsonb_agg(k) from jsonb_array_elements_text(p_changes #> '{permissions,to}') k
            where not (p_changes #> '{permissions,from}') ? k)),
        'Removed: ' || private.permission_labels(
          (select jsonb_agg(k) from jsonb_array_elements_text(p_changes #> '{permissions,from}') k
            where not (p_changes #> '{permissions,to}') ? k))), ''), 'No change')
    when p_action in ('role.retired', 'role.restored') then
      p_changes #>> '{name,to}'
    when p_action = 'campaign.created' then
      (p_changes #>> '{code,to}') || ' ' || (p_changes #>> '{name,to}')
    when p_action = 'campaign.updated' then
      'Changed: ' || (select string_agg(x, ', ') from jsonb_array_elements_text(p_changes -> 'changed') x)
    when p_action = 'campaign.submitted' then
      'Sent for approval'
    when p_action = 'campaign.approved' then
      coalesce(p_changes #>> '{note,to}', 'Approved')
    when p_action in ('campaign.rejected', 'campaign.cancelled') then
      'Reason: ' || (p_changes #>> '{note,to}')
    when p_action = 'campaign.closed' then
      'Closed with the post-campaign review'
  end;
$$;

revoke all on function private.audit_detail(text, jsonb) from public, anon, authenticated;

-- Same signature as migrations 17, 19 and 21. Adds the 'campaigns' event group and names the
-- campaign an entry is about (code and name; never the budget).
create or replace function public.list_audit_logs(
  p_from   date    default null,
  p_to     date    default null,
  p_tz     text    default 'UTC',
  p_event  text    default null,
  p_about  text    default null,
  p_actor  text    default null,
  p_limit  integer default 25,
  p_offset integer default 0
)
returns table (
  id          uuid,
  occurred_at timestamptz,
  action      text,
  summary     text,
  detail      text,
  actor_type  text,
  actor_id    uuid,
  actor_name  text,
  about_id    uuid,
  about_name  text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz    text := coalesce(nullif(btrim(p_tz), ''), 'UTC');
  v_event text := nullif(btrim(coalesce(p_event, '')), '');
  v_about text := nullif(btrim(coalesce(p_about, '')), '');
  v_actor text := nullif(btrim(coalesce(p_actor, '')), '');
  v_start timestamptz;
  v_end   timestamptz;
begin
  perform private.require_permission('audit_logs.view');

  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_tz) then
    raise exception 'Unknown time zone: %', v_tz using errcode = 'invalid_parameter_value';
  end if;
  if p_from is not null and p_to is not null and p_from > p_to then
    raise exception 'The start date is after the end date' using errcode = 'invalid_parameter_value';
  end if;
  if v_event is not null
     and v_event not in ('changes', 'sign_ins', 'settings', 'lists', 'roles', 'campaigns')
     and v_event !~ '^[a-z][a-z_]*\.[a-z][a-z_]*$' then
    raise exception 'Unknown event: %', v_event using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_about) > 100 or char_length(v_actor) > 100 then
    raise exception 'Search text is too long' using errcode = 'invalid_parameter_value';
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'Page size must be 1 to 100' using errcode = 'invalid_parameter_value';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'Offset must be 0 or more' using errcode = 'invalid_parameter_value';
  end if;

  v_start := p_from::timestamp at time zone v_tz;
  v_end   := (p_to + 1)::timestamp at time zone v_tz;

  v_about := replace(replace(replace(v_about, '\', '\\'), '%', '\%'), '_', '\_');
  v_actor := replace(replace(replace(v_actor, '\', '\\'), '%', '\%'), '_', '\_');

  return query
  select
    a.id,
    a.occurred_at,
    a.action,
    a.summary,
    private.audit_detail(a.action, a.changes),
    a.actor_type,
    a.actor_id,
    ap.display_name,
    case when a.resource_type = 'user' then a.resource_id end,
    coalesce(tp.display_name, ts.name, ti.name, tr.name, tc.code || ' ' || tc.name),
    count(*) over ()
  from public.audit_logs a
  left join public.profiles ap on ap.id = a.actor_id
  left join public.profiles tp on a.resource_type = 'user' and tp.id = a.resource_id
  left join public.settings ts on a.resource_type = 'setting' and ts.id = a.resource_id
  left join public.list_items ti on a.resource_type = 'list_item' and ti.id = a.resource_id
  left join public.roles tr on a.resource_type = 'role' and tr.id = a.resource_id
  left join public.campaigns tc on a.resource_type = 'campaign' and tc.id = a.resource_id
  where (v_start is null or a.occurred_at >= v_start)
    and (v_end is null or a.occurred_at < v_end)
    and (v_event is null
         or (v_event = 'changes'   and a.action like 'user.%')
         or (v_event = 'sign_ins'  and a.action like 'auth.%')
         or (v_event = 'settings'  and a.action like 'setting.%')
         or (v_event = 'lists'     and a.action like 'list\_item.%')
         or (v_event = 'roles'     and a.action like 'role.%')
         or (v_event = 'campaigns' and a.action like 'campaign.%')
         or a.action = v_event)
    and (v_about is null
         or tp.display_name ilike '%' || v_about || '%'
         or tp.email ilike '%' || v_about || '%'
         or ts.name ilike '%' || v_about || '%'
         or ti.name ilike '%' || v_about || '%'
         or tr.name ilike '%' || v_about || '%'
         or tc.name ilike '%' || v_about || '%'
         or tc.code ilike '%' || v_about || '%')
    and (v_actor is null
         or ap.display_name ilike '%' || v_actor || '%'
         or ap.email ilike '%' || v_actor || '%')
  order by a.occurred_at desc, a.id desc
  limit p_limit
  offset p_offset;
end;
$$;


-- =======================================================================================
-- Who may call the public functions: signed-in users only; each checks its permission
-- =======================================================================================

revoke all on function public.create_campaign(jsonb, text) from public, anon;
revoke all on function public.update_campaign(uuid, jsonb, timestamptz, text) from public, anon;
revoke all on function public.submit_campaign(uuid, text) from public, anon;
revoke all on function public.decide_campaign(uuid, boolean, text, text) from public, anon;
revoke all on function public.close_campaign(uuid, jsonb, text) from public, anon;
revoke all on function public.cancel_campaign(uuid, text, text) from public, anon;
revoke all on function public.list_campaigns(text, text, uuid, uuid, boolean, integer, integer) from public, anon;
revoke all on function public.get_campaign(uuid) from public, anon;
revoke all on function public.list_campaign_owners() from public, anon;

grant execute on function public.create_campaign(jsonb, text) to authenticated;
grant execute on function public.update_campaign(uuid, jsonb, timestamptz, text) to authenticated;
grant execute on function public.submit_campaign(uuid, text) to authenticated;
grant execute on function public.decide_campaign(uuid, boolean, text, text) to authenticated;
grant execute on function public.close_campaign(uuid, jsonb, text) to authenticated;
grant execute on function public.cancel_campaign(uuid, text, text) to authenticated;
grant execute on function public.list_campaigns(text, text, uuid, uuid, boolean, integer, integer) to authenticated;
grant execute on function public.get_campaign(uuid) to authenticated;
grant execute on function public.list_campaign_owners() to authenticated;
