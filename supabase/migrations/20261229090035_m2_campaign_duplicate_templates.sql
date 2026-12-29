-- Migration 35: Campaigns, duplicate a campaign and templates (tracker M2-7, part 1; product
-- owner's go-ahead 2026-12-29).
--
-- Sources: the proposal (M2: calendar, templates, duplicate a campaign) and the Marketing
-- requirements (Specialists, Associates and Interns "cannot ... copy files or campaigns"; the
-- Director and Manager have all marketing data).
--
--   * permission  campaigns.duplicate ("Duplicate campaigns and keep templates"): the Marketing
--                 Director and Marketing Manager. The Administrator can give it to others.
--   * duplicate_campaign: a new draft from any campaign the caller can see, any status. Copies
--     brand, type, objective, target audience, channels, industries, regions, targets, and the
--     budget and currency when the caller can see that campaign's budget. Not copied: dates
--     (set for the new run), costs, results, links, the timeline, notes and the review. The
--     caller owns the copy. Retired list values are left off and named in the result.
--   * campaign_templates (+ campaign_template_list_items): reusable starting points without
--     dates, budget or owner. Saved from a campaign, renamed, retired and restored by holders
--     of campaigns.duplicate; used by everyone who can create campaigns
--     (create_campaign_from_template). No budget amount, because templates reach everyone.
--     Never deleted. No template editor: save a new one from an updated campaign.
--   * get_campaign: can.duplicate. Change History: campaign.created says what a campaign was
--     duplicated or made from; campaign.template_created / _updated / _retired / _restored
--     (Campaigns filter), named in list_audit_logs.


-- =======================================================================================
-- 1. The permission
-- =======================================================================================
insert into public.permissions (key, module, action, description, label) values
  ('campaigns.duplicate', 'campaigns', 'duplicate',
   'Duplicate any campaign they can see, and save, rename, retire and restore campaign templates.',
   'Duplicate campaigns and keep templates')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key = 'campaigns.duplicate'
where r.key in ('marketing_director', 'marketing_manager')
on conflict do nothing;


-- =======================================================================================
-- 2. Templates
-- =======================================================================================
create table public.campaign_templates (
  id               uuid          primary key default gen_random_uuid(),
  name             text          not null,
  description      text,
  brand_list       text          not null default 'brands',
  brand_id         uuid,
  type_list        text          not null default 'campaign_types',
  campaign_type_id uuid,
  objective        text,
  target_audience  text,
  target_leads     integer,
  target_mqls      integer,
  target_sqls      integer,
  target_won_deals integer,
  target_revenue   numeric(14,2),
  source_code      text,
  status           text          not null default 'active',
  created_at       timestamptz   not null default now(),
  created_by       uuid          not null references public.profiles (id),
  updated_at       timestamptz   not null default now(),
  updated_by       uuid          not null references public.profiles (id),
  retired_at       timestamptz,
  retired_by       uuid          references public.profiles (id),

  constraint campaign_templates_name_check check (name = btrim(name) and char_length(name) between 1 and 100),
  constraint campaign_templates_description_check check (char_length(description) <= 500),
  constraint campaign_templates_brand_list check (brand_list = 'brands'),
  constraint campaign_templates_type_list check (type_list = 'campaign_types'),
  constraint campaign_templates_brand_fk foreign key (brand_list, brand_id)
    references public.list_items (list_key, id),
  constraint campaign_templates_type_fk foreign key (type_list, campaign_type_id)
    references public.list_items (list_key, id),
  constraint campaign_templates_objective_length check (char_length(objective) <= 2000),
  constraint campaign_templates_audience_length check (char_length(target_audience) <= 1000),
  constraint campaign_templates_counts_check check (
    coalesce(target_leads, 0) >= 0 and coalesce(target_mqls, 0) >= 0 and coalesce(target_sqls, 0) >= 0
    and coalesce(target_won_deals, 0) >= 0 and coalesce(target_revenue, 0) >= 0),
  constraint campaign_templates_status_check check (status in ('active', 'retired')),
  constraint campaign_templates_retired_check check (
    (status = 'retired') = (retired_at is not null) and (retired_at is null) = (retired_by is null))
);

create unique index campaign_templates_name_key on public.campaign_templates (lower(name));
create index campaign_templates_brand_idx on public.campaign_templates (brand_list, brand_id);
create index campaign_templates_type_idx on public.campaign_templates (type_list, campaign_type_id);

comment on table public.campaign_templates is
  'Reusable starting points for campaigns (migration 35): no dates, budget or owner. Retired, '
  'never deleted. Read and written only through the campaign functions.';
comment on column public.campaign_templates.source_code is
  'The code of the campaign it was saved from, for reference.';

create table public.campaign_template_list_items (
  template_id uuid not null references public.campaign_templates (id) on delete restrict,
  list_key    text not null,
  item_id     uuid not null,
  primary key (template_id, item_id),
  constraint campaign_template_list_items_list_check check (list_key in ('channels', 'industries', 'regions')),
  constraint campaign_template_list_items_item_fk foreign key (list_key, item_id)
    references public.list_items (list_key, id)
);

create index campaign_template_list_items_item_idx on public.campaign_template_list_items (list_key, item_id);

comment on table public.campaign_template_list_items is
  'A template''s channels, industries and regions (migration 35).';

alter table public.campaign_templates enable row level security;
alter table public.campaign_template_list_items enable row level security;
revoke all on table public.campaign_templates from anon, authenticated, service_role;
revoke all on table public.campaign_template_list_items from anon, authenticated, service_role;


-- =======================================================================================
-- 3. Helpers (not callable by clients)
-- =======================================================================================

-- A new draft with the next code of the year (as create_campaign, migration 23), owned by
-- p_actor, with its first timeline entry. Returns its id.
create or replace function private.campaign_new_draft(p_actor uuid, p_name text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_year text := to_char(now() at time zone 'Asia/Manila', 'YYYY');
  v_next integer;
  v_id   uuid;
begin
  perform pg_advisory_xact_lock(hashtext('crm.campaign_code'));
  select coalesce(max(substring(code from 10)::integer), 0) + 1 into v_next
    from public.campaigns where code like 'CMP-' || v_year || '-%';
  insert into public.campaigns (code, name, owner_id, created_by, updated_by)
  values ('CMP-' || v_year || '-' || lpad(v_next::text, 3, '0'), p_name, p_actor, p_actor, p_actor)
  returning id into v_id;
  insert into public.campaign_status_changes (campaign_id, from_status, to_status, changed_by)
  values (v_id, null, 'draft', p_actor);
  return v_id;
end;
$$;

-- A name for a new campaign: trimmed, 1 to 200 characters.
create or replace function private.campaign_new_name(p_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := nullif(btrim(coalesce(p_name, '')), '');
begin
  if v is null then
    raise exception 'Enter a campaign name' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v) > 200 then
    raise exception 'The campaign name can be up to 200 characters' using errcode = 'invalid_parameter_value';
  end if;
  return v;
end;
$$;

-- A template name: trimmed, 1 to 100 characters, not used by another template (any status).
create or replace function private.campaign_template_name(p_name text, p_except uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v     text := nullif(btrim(coalesce(p_name, '')), '');
  v_old public.campaign_templates;
begin
  if v is null then
    raise exception 'Enter a template name' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v) > 100 then
    raise exception 'The template name can be up to 100 characters' using errcode = 'invalid_parameter_value';
  end if;
  select * into v_old from public.campaign_templates
   where lower(name) = lower(v) and id is distinct from p_except;
  if v_old.id is not null then
    raise exception '%', case when v_old.status = 'retired'
      then 'A retired template is named ' || v_old.name || '. Restore it, or use another name'
      else 'A template named ' || v_old.name || ' already exists' end
      using errcode = 'unique_violation';
  end if;
  return v;
end;
$$;

-- The fields of a new campaign made from a campaign or a template, as apply_campaign_fields
-- takes them, using active list values only. p_dropped collects the retired ones left off.
create or replace function private.campaign_copy_fields(
  p_brand uuid, p_type uuid, p_objective text, p_audience text,
  p_leads integer, p_mqls integer, p_sqls integer, p_won integer, p_revenue numeric,
  p_items uuid[], p_budget numeric, p_currency uuid, p_with_budget boolean,
  out p_fields jsonb, out p_dropped text[])
language plpgsql
stable
set search_path = ''
as $$
declare
  v_item public.list_items;
begin
  p_dropped := '{}';
  p_fields := jsonb_strip_nulls(jsonb_build_object(
    'objective', p_objective, 'target_audience', p_audience,
    'target_leads', p_leads, 'target_mqls', p_mqls, 'target_sqls', p_sqls,
    'target_won_deals', p_won, 'target_revenue', p_revenue));

  for v_item in select i.* from public.list_items i
                 where i.id = any (array[p_brand, p_type] || coalesce(p_items, '{}')
                                   || case when p_with_budget then array[p_currency] else '{}' end)
                 order by i.list_key, lower(i.name) loop
    if v_item.status <> 'active' then
      p_dropped := p_dropped || v_item.name;
      continue;
    end if;
    case v_item.list_key
      when 'brands' then p_fields := p_fields || jsonb_build_object('brand_id', v_item.id);
      when 'campaign_types' then p_fields := p_fields || jsonb_build_object('campaign_type_id', v_item.id);
      when 'currencies' then p_fields := p_fields || jsonb_build_object('currency_id', v_item.id);
      else
        p_fields := jsonb_set(p_fields,
          array[case v_item.list_key when 'channels' then 'channel_ids'
                                     when 'industries' then 'industry_ids' else 'region_ids' end],
          coalesce(p_fields -> case v_item.list_key when 'channels' then 'channel_ids'
                                                    when 'industries' then 'industry_ids' else 'region_ids' end,
                   '[]'::jsonb) || to_jsonb(v_item.id));
    end case;
  end loop;
  if p_with_budget and p_budget is not null then
    p_fields := p_fields || jsonb_build_object('budget_amount', p_budget);
  end if;
end;
$$;

revoke all on function private.campaign_new_draft(uuid, text) from public, anon, authenticated;
revoke all on function private.campaign_new_name(text) from public, anon, authenticated;
revoke all on function private.campaign_template_name(text, uuid) from public, anon, authenticated;
revoke all on function private.campaign_copy_fields(uuid, uuid, text, text, integer, integer, integer,
  integer, numeric, uuid[], numeric, uuid, boolean) from public, anon, authenticated;


-- =======================================================================================
-- 4. Duplicating a campaign
-- =======================================================================================

-- Returns { id, code, dropped: [names of retired list values left off] }.
create or replace function public.duplicate_campaign(
  p_campaign_id uuid, p_name text, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('campaigns.duplicate');
  src     public.campaigns;
  v_name  text;
  v_copy  record;
  v_id    uuid;
  c       public.campaigns;
begin
  if not private.user_has_permission(v_actor, 'campaigns.create') then
    raise exception 'Not allowed: campaigns.create is required' using errcode = 'insufficient_privilege';
  end if;
  select * into src from public.campaigns where id = p_campaign_id;
  if not found or not private.campaign_visible(v_actor, src.owner_id, src.created_by) then
    raise exception 'Campaign not found' using errcode = 'no_data_found';
  end if;
  v_name := private.campaign_new_name(p_name);

  select * into v_copy from private.campaign_copy_fields(
    src.brand_id, src.campaign_type_id, src.objective, src.target_audience,
    src.target_leads, src.target_mqls, src.target_sqls, src.target_won_deals, src.target_revenue,
    (select array_agg(l.item_id) from public.campaign_list_items l where l.campaign_id = src.id),
    src.budget_amount, src.currency_id,
    private.campaign_budget_visible(v_actor, src.owner_id, src.created_by)
      and private.campaign_can_set_budget(v_actor, v_actor, v_actor));

  v_id := private.campaign_new_draft(v_actor, v_name);
  perform private.apply_campaign_fields(
    v_actor, v_id, v_copy.p_fields, private.campaign_can_set_budget(v_actor, v_actor, v_actor), false);

  select * into c from public.campaigns where id = v_id;
  perform private.write_audit(
    'user', v_actor, 'campaign.created', 'campaign', v_id,
    'Campaign created: ' || c.code || ' ' || c.name,
    jsonb_build_object('code', jsonb_build_object('from', null, 'to', c.code),
                       'name', jsonb_build_object('from', null, 'to', c.name),
                       'duplicated_from', jsonb_build_object('from', null, 'to', src.code)),
    jsonb_build_object('source_campaign_id', src.id), left(p_request_id, 100));
  return jsonb_build_object('id', v_id, 'code', c.code, 'dropped', to_jsonb(v_copy.p_dropped));
end;
$$;

revoke all on function public.duplicate_campaign(uuid, text, text) from public, anon;
grant execute on function public.duplicate_campaign(uuid, text, text) to authenticated;


-- =======================================================================================
-- 5. Templates: save, rename, retire and restore, list, use
-- =======================================================================================

-- Saves a campaign the caller can see as a new template. Returns
-- { id, dropped: [names of retired list values left off] }.
create or replace function public.save_campaign_as_template(
  p_campaign_id uuid, p_name text, p_description text default null, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := private.require_permission('campaigns.duplicate');
  src       public.campaigns;
  v_name    text;
  v_desc    text := nullif(btrim(coalesce(p_description, '')), '');
  v_dropped text[] := '{}';
  v_item    public.list_items;
  v_id      uuid;
begin
  select * into src from public.campaigns where id = p_campaign_id;
  if not found or not private.campaign_visible(v_actor, src.owner_id, src.created_by) then
    raise exception 'Campaign not found' using errcode = 'no_data_found';
  end if;
  v_name := private.campaign_template_name(p_name, null);
  if char_length(v_desc) > 500 then
    raise exception 'The description can be up to 500 characters' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.campaign_templates
    (name, description, objective, target_audience, target_leads, target_mqls, target_sqls,
     target_won_deals, target_revenue, source_code, created_by, updated_by)
  values (v_name, v_desc, src.objective, src.target_audience, src.target_leads, src.target_mqls,
          src.target_sqls, src.target_won_deals, src.target_revenue, src.code, v_actor, v_actor)
  returning id into v_id;

  for v_item in select i.* from public.list_items i
                 where i.id in (src.brand_id, src.campaign_type_id)
                    or i.id in (select l.item_id from public.campaign_list_items l where l.campaign_id = src.id)
                 order by i.list_key, lower(i.name) loop
    if v_item.status <> 'active' then
      v_dropped := v_dropped || v_item.name;
    elsif v_item.list_key = 'brands' then
      update public.campaign_templates set brand_id = v_item.id where id = v_id;
    elsif v_item.list_key = 'campaign_types' then
      update public.campaign_templates set campaign_type_id = v_item.id where id = v_id;
    else
      insert into public.campaign_template_list_items (template_id, list_key, item_id)
      values (v_id, v_item.list_key, v_item.id);
    end if;
  end loop;

  perform private.write_audit(
    'user', v_actor, 'campaign.template_created', 'campaign_template', v_id,
    'Template created: ' || v_name,
    jsonb_build_object('name', jsonb_build_object('from', null, 'to', v_name),
                       'from_campaign', jsonb_build_object('from', null, 'to', src.code)),
    jsonb_build_object('source_campaign_id', src.id), left(p_request_id, 100));
  return jsonb_build_object('id', v_id, 'dropped', to_jsonb(v_dropped));
end;
$$;

revoke all on function public.save_campaign_as_template(uuid, text, text, text) from public, anon;
grant execute on function public.save_campaign_as_template(uuid, text, text, text) to authenticated;

-- Renames a template and changes its description. Returns false when nothing changed.
create or replace function public.update_campaign_template(
  p_template_id uuid, p_name text, p_description text default null, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := private.require_permission('campaigns.duplicate');
  t         public.campaign_templates;
  v_name    text;
  v_desc    text := nullif(btrim(coalesce(p_description, '')), '');
  v_changes jsonb := '{}';
begin
  select * into t from public.campaign_templates where id = p_template_id for update;
  if not found then
    raise exception 'Template not found' using errcode = 'no_data_found';
  end if;
  v_name := private.campaign_template_name(p_name, t.id);
  if char_length(v_desc) > 500 then
    raise exception 'The description can be up to 500 characters' using errcode = 'invalid_parameter_value';
  end if;
  if v_name is distinct from t.name then
    v_changes := v_changes || jsonb_build_object('name', jsonb_build_object('from', t.name, 'to', v_name));
  end if;
  if v_desc is distinct from t.description then
    v_changes := v_changes || jsonb_build_object('description',
      jsonb_build_object('from', t.description, 'to', v_desc));
  end if;
  if v_changes = '{}'::jsonb then
    return false;
  end if;

  update public.campaign_templates
     set name = v_name, description = v_desc, updated_at = now(), updated_by = v_actor
   where id = t.id;
  perform private.write_audit(
    'user', v_actor, 'campaign.template_updated', 'campaign_template', t.id,
    'Template changed: ' || v_name, v_changes, null, left(p_request_id, 100));
  return true;
end;
$$;

revoke all on function public.update_campaign_template(uuid, text, text, text) from public, anon;
grant execute on function public.update_campaign_template(uuid, text, text, text) to authenticated;

-- Retires (p_retired true) or restores a template. Returns false when it already was.
create or replace function public.set_campaign_template_retired(
  p_template_id uuid, p_retired boolean, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('campaigns.duplicate');
  t       public.campaign_templates;
begin
  if p_retired is null then
    raise exception 'Invalid value for retired' using errcode = 'invalid_parameter_value';
  end if;
  select * into t from public.campaign_templates where id = p_template_id for update;
  if not found then
    raise exception 'Template not found' using errcode = 'no_data_found';
  end if;
  if (t.status = 'retired') = p_retired then
    return false;
  end if;
  update public.campaign_templates
     set status = case when p_retired then 'retired' else 'active' end,
         retired_at = case when p_retired then now() end,
         retired_by = case when p_retired then v_actor end,
         updated_at = now(), updated_by = v_actor
   where id = t.id;
  perform private.write_audit(
    'user', v_actor,
    case when p_retired then 'campaign.template_retired' else 'campaign.template_restored' end,
    'campaign_template', t.id,
    case when p_retired then 'Template retired: ' else 'Template restored: ' end || t.name,
    jsonb_build_object('name', jsonb_build_object('from', null, 'to', t.name)),
    null, left(p_request_id, 100));
  return true;
end;
$$;

revoke all on function public.set_campaign_template_retired(uuid, boolean, text) from public, anon;
grant execute on function public.set_campaign_template_retired(uuid, boolean, text) to authenticated;

-- The templates: active ones for everyone who can create campaigns; retired ones too
-- (p_include_retired) for holders of campaigns.duplicate. Newest change first.
create or replace function public.list_campaign_templates(p_include_retired boolean default false)
returns table (
  id               uuid,
  name             text,
  description      text,
  status           text,
  brand_name       text,
  type_name        text,
  channel_names    text[],
  source_code      text,
  updated_at       timestamptz,
  updated_by_name  text,
  retired_at       timestamptz,
  retired_by_name  text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('campaigns.create');
  v_all   boolean := coalesce(p_include_retired, false)
                     and private.user_has_permission(v_actor, 'campaigns.duplicate');
begin
  return query
  select t.id, t.name, t.description, t.status, b.name, ty.name,
         coalesce((select array_agg(i.name order by lower(i.name))
                     from public.campaign_template_list_items l
                     join public.list_items i on i.id = l.item_id
                    where l.template_id = t.id and l.list_key = 'channels'), '{}'),
         t.source_code, t.updated_at, up.display_name, t.retired_at, rp.display_name
  from public.campaign_templates t
  left join public.list_items b on b.id = t.brand_id
  left join public.list_items ty on ty.id = t.campaign_type_id
  left join public.profiles up on up.id = t.updated_by
  left join public.profiles rp on rp.id = t.retired_by
  where t.status = 'active' or v_all
  order by t.status, lower(t.name), t.id;
end;
$$;

revoke all on function public.list_campaign_templates(boolean) from public, anon;
grant execute on function public.list_campaign_templates(boolean) to authenticated;

-- A new draft from an active template. p_fields: name, and owner_id for people with
-- campaigns.update. Returns { id, code, dropped: [names of retired list values left off] }.
create or replace function public.create_campaign_from_template(
  p_template_id uuid, p_fields jsonb, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_permission('campaigns.create');
  t       public.campaign_templates;
  v_name  text;
  v_copy  record;
  v_id    uuid;
  c       public.campaigns;
begin
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'Enter a campaign name' using errcode = 'invalid_parameter_value';
  end if;
  select * into t from public.campaign_templates where id = p_template_id;
  if not found or t.status <> 'active' then
    raise exception 'Template not found' using errcode = 'no_data_found';
  end if;
  v_name := private.campaign_new_name(private.campaign_text(p_fields, 'name', 200));

  select * into v_copy from private.campaign_copy_fields(
    t.brand_id, t.campaign_type_id, t.objective, t.target_audience,
    t.target_leads, t.target_mqls, t.target_sqls, t.target_won_deals, t.target_revenue,
    (select array_agg(l.item_id) from public.campaign_template_list_items l where l.template_id = t.id),
    null, null, false);

  v_id := private.campaign_new_draft(v_actor, v_name);
  perform private.apply_campaign_fields(
    v_actor, v_id,
    v_copy.p_fields || case when p_fields ? 'owner_id'
                            then jsonb_build_object('owner_id', p_fields -> 'owner_id') else '{}' end,
    private.campaign_can_set_budget(v_actor, v_actor, v_actor),
    private.user_has_permission(v_actor, 'campaigns.update'));

  select * into c from public.campaigns where id = v_id;
  perform private.write_audit(
    'user', v_actor, 'campaign.created', 'campaign', v_id,
    'Campaign created: ' || c.code || ' ' || c.name,
    jsonb_build_object('code', jsonb_build_object('from', null, 'to', c.code),
                       'name', jsonb_build_object('from', null, 'to', c.name),
                       'template', jsonb_build_object('from', null, 'to', t.name)),
    jsonb_build_object('template_id', t.id), left(p_request_id, 100));
  return jsonb_build_object('id', v_id, 'code', c.code, 'dropped', to_jsonb(v_copy.p_dropped));
end;
$$;

revoke all on function public.create_campaign_from_template(uuid, jsonb, text) from public, anon;
grant execute on function public.create_campaign_from_template(uuid, jsonb, text) to authenticated;


-- =======================================================================================
-- 6. The campaign page: can.duplicate (same signature as migration 34)
-- =======================================================================================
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
    'spend', case when v_see then (
      select jsonb_build_object(
        'committed', s.committed, 'actual', s.actual,
        'expenses', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'id', e.id, 'category', i.name, 'kind', e.kind, 'amount', e.amount,
                   'spent_on', e.spent_on, 'description', e.description,
                   'recorded_by', rp.display_name, 'recorded_at', e.created_at,
                   'paid_at', e.paid_at, 'voided_at', e.voided_at,
                   'voided_by', vp.display_name, 'void_reason', e.void_reason)
                 order by e.spent_on desc, e.created_at desc, e.id)
            from public.campaign_expenses e
            join public.list_items i on i.id = e.category_id
            left join public.profiles rp on rp.id = e.created_by
            left join public.profiles vp on vp.id = e.voided_by
           where e.campaign_id = c.id), '[]'))
      from private.campaign_spend(c.id) s) end,
    'results', private.campaign_results(c, v_see),
    'links', coalesce((select jsonb_agg(jsonb_build_object(
                         'id', l.id, 'label', l.label, 'channel', ch.name, 'medium', md.name,
                         'destination', l.destination, 'term', l.utm_term, 'url', l.url,
                         'status', l.status, 'created_by', cp.display_name, 'created_at', l.created_at,
                         'retired_by', rp.display_name, 'retired_at', l.retired_at)
                       order by l.status, l.created_at desc, l.id)
                         from public.campaign_links l
                         join public.list_items ch on ch.id = l.channel_id
                         join public.list_items md on md.id = l.medium_id
                         left join public.profiles cp on cp.id = l.created_by
                         left join public.profiles rp on rp.id = l.retired_by
                        where l.campaign_id = c.id), '[]'),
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
      'record_spend', v_see and v_set and c.status = 'approved',
      'record_results', c.status = 'approved' and private.campaign_can_record_results(v_actor, c),
      'manage_links', c.status in ('draft', 'pending_approval', 'approved')
                      and private.campaign_can_record_results(v_actor, c),
      'change_owner', private.user_has_permission(v_actor, 'campaigns.update'),
      'duplicate', private.user_has_permission(v_actor, 'campaigns.duplicate')
                   and private.user_has_permission(v_actor, 'campaigns.create'))
  );
end;
$$;


-- =======================================================================================
-- 7. Change History (same signatures as migrations 34 and 32): duplicated and template
--    entries, and templates named in the list.
-- =======================================================================================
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
      || case when p_changes ? 'position' then '; position moves with the role' else '' end
    when p_action = 'user.profile_updated' then
      (p_changes #>> '{display_name,from}') || ' → ' || (p_changes #>> '{display_name,to}')
    when p_action = 'user.position_changed' then
      coalesce(p_changes #>> '{position,from}', 'None') || ' → '
      || coalesce(p_changes #>> '{position,to}', 'None')
    when p_action in ('setting.changed', 'setting.restored') then
      (p_changes #>> '{value,from}') || ' → ' || (p_changes #>> '{value,to}')
    when p_action = 'list_item.created' then
      (p_changes #>> '{name,to}') || coalesce(' (' || (p_changes #>> '{code,to}') || ')', '')
      || case when p_changes ? 'needs_review' then ', suggested from a form' else '' end
    when p_action = 'list_item.updated' then
      concat_ws('; ',
        case when p_changes ? 'name' then
          (p_changes #>> '{name,from}') || ' → ' || (p_changes #>> '{name,to}') end,
        case when p_changes ? 'code' then
          'code ' || coalesce(p_changes #>> '{code,from}', 'none') || ' → '
                  || coalesce(p_changes #>> '{code,to}', 'none') end)
    when p_action in ('list_item.retired', 'list_item.restored', 'list_item.kept') then
      p_changes #>> '{name,to}'
    when p_action = 'list_item.deleted' then
      (p_changes #>> '{name,from}') || coalesce(' (' || (p_changes #>> '{code,from}') || ')', '')
    when p_action = 'list_item.merged' then
      (p_changes #>> '{name,from}') || ' merged into ' || (p_changes #>> '{name,to}')
      || '; ' || (p_changes #>> '{campaigns,to}')
      || case when (p_changes #>> '{campaigns,to}') = '1' then ' campaign moved' else ' campaigns moved' end
      || case when coalesce((p_changes #>> '{results,to}')::integer, 0) > 0
              then ', ' || (p_changes #>> '{results,to}') || ' channel results moved' else '' end
    when p_action = 'list_item.marked_distinct' then
      (p_changes #>> '{name,from}') || ' and ' || (p_changes #>> '{name,to}') || ' are not the same'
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
    when p_action = 'role.deleted' then
      p_changes #>> '{name,from}'
    when p_action = 'campaign.created' then
      (p_changes #>> '{code,to}') || ' ' || (p_changes #>> '{name,to}')
      || coalesce(', duplicated from ' || (p_changes #>> '{duplicated_from,to}'), '')
      || coalesce(', from the template ' || (p_changes #>> '{template,to}'), '')
    when p_action = 'campaign.template_created' then
      (p_changes #>> '{name,to}') || coalesce(', saved from ' || (p_changes #>> '{from_campaign,to}'), '')
    when p_action = 'campaign.template_updated' then
      concat_ws('; ',
        case when p_changes ? 'name' then
          (p_changes #>> '{name,from}') || ' → ' || (p_changes #>> '{name,to}') end,
        case when p_changes ? 'description' then 'description changed' end)
    when p_action in ('campaign.template_retired', 'campaign.template_restored') then
      p_changes #>> '{name,to}'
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
    when p_action = 'campaign.expense_added' then
      case p_changes #>> '{kind,to}' when 'actual' then 'Actual cost' else 'Committed cost' end
      || ', ' || (p_changes #>> '{category,to}')
    when p_action = 'campaign.expense_paid' then
      'Marked as paid: ' || (p_changes #>> '{category,to}')
    when p_action = 'campaign.expense_voided' then
      (p_changes #>> '{category,to}') || '. Reason: ' || (p_changes #>> '{note,to}')
    when p_action in ('campaign.results_saved', 'campaign.results_removed') then
      (p_changes #>> '{channel,to}') || ', '
      || to_char(((p_changes #>> '{month,to}') || '-01')::date, 'Mon YYYY')
      || coalesce(': ' || (
           select string_agg(
                    k || ' ' || private.campaign_count_text(p_changes #>> array[k, 'from'])
                      || ' → ' || private.campaign_count_text(p_changes #>> array[k, 'to']),
                    '; ' order by o)
             from unnest(array['reach', 'impressions', 'clicks', 'engagements', 'registrations'])
                  with ordinality as f (k, o)
            where p_changes ? k), '')
    when p_action in ('campaign.link_created', 'campaign.link_retired', 'campaign.link_restored') then
      (p_changes #>> '{channel,to}') || ', ' || (p_changes #>> '{label,to}')
      || coalesce(' (' || (p_changes #>> '{medium,to}') || ')', '')
  end;
$$;

revoke all on function private.audit_detail(text, jsonb) from public, anon, authenticated;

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
  -- Matches past this many are not counted or paged; total_count is cap + 1 when there are more.
  c_cap   constant integer := 1000;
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
  with hits as materialized (
    -- At most cap + 1 matches, newest first: enough to page through the first 1,000 and to
    -- know whether there are more.
    select a.id, a.occurred_at
    from public.audit_logs a
    left join public.profiles ap on ap.id = a.actor_id
    left join public.profiles tp on a.resource_type = 'user' and tp.id = a.resource_id
    left join public.settings ts on a.resource_type = 'setting' and ts.id = a.resource_id
    left join public.list_items ti on a.resource_type = 'list_item' and ti.id = a.resource_id
    left join public.roles tr on a.resource_type = 'role' and tr.id = a.resource_id
    left join public.campaigns tc on a.resource_type = 'campaign' and tc.id = a.resource_id
    left join public.campaign_templates tt on a.resource_type = 'campaign_template' and tt.id = a.resource_id
    left join lateral (
      select d.changes #>> '{name,from}' as name
      from public.audit_logs d
      where d.resource_type = a.resource_type and d.resource_id = a.resource_id
        and d.action in ('list_item.deleted', 'role.deleted')
      limit 1
    ) gone on a.resource_type in ('list_item', 'role') and ti.id is null and tr.id is null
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
           or gone.name ilike '%' || v_about || '%'
           or tc.name ilike '%' || v_about || '%'
           or tc.code ilike '%' || v_about || '%'
           or tt.name ilike '%' || v_about || '%')
      and (v_actor is null
           or ap.display_name ilike '%' || v_actor || '%'
           or ap.email ilike '%' || v_actor || '%')
    order by a.occurred_at desc, a.id desc
    limit c_cap + 1
  ),
  counted as (
    select count(*) as n from hits
  ),
  page as (
    -- The requested page, never past the first 1,000 matches.
    select h.id, h.occurred_at
    from hits h
    order by h.occurred_at desc, h.id desc
    limit greatest(0, least(p_limit, c_cap - p_offset))
    offset p_offset
  )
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
    coalesce(tp.display_name, ts.name, ti.name, tr.name, tc.code || ' ' || tc.name, tt.name, gone.name),
    (select n from counted)
  from page pg
  join public.audit_logs a on a.id = pg.id
  left join public.profiles ap on ap.id = a.actor_id
  left join public.profiles tp on a.resource_type = 'user' and tp.id = a.resource_id
  left join public.settings ts on a.resource_type = 'setting' and ts.id = a.resource_id
  left join public.list_items ti on a.resource_type = 'list_item' and ti.id = a.resource_id
  left join public.roles tr on a.resource_type = 'role' and tr.id = a.resource_id
  left join public.campaigns tc on a.resource_type = 'campaign' and tc.id = a.resource_id
  left join public.campaign_templates tt on a.resource_type = 'campaign_template' and tt.id = a.resource_id
  left join lateral (
    select d.changes #>> '{name,from}' as name
    from public.audit_logs d
    where d.resource_type = a.resource_type and d.resource_id = a.resource_id
      and d.action in ('list_item.deleted', 'role.deleted')
    limit 1
  ) gone on a.resource_type in ('list_item', 'role') and ti.id is null and tr.id is null
  order by pg.occurred_at desc, pg.id desc;
end;
$$;

revoke all on function public.list_audit_logs(date, date, text, text, text, text, integer, integer)
  from public, anon;
grant execute on function public.list_audit_logs(date, date, text, text, text, text, integer, integer)
  to authenticated;
