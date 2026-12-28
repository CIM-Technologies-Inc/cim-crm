-- Migration 29: Campaigns, channel results (tracker M2-4, slice 2 of the rest of Campaigns;
-- product owner's go-ahead 2026-12-28).
--
-- Sources: the proposal (M2: reach, impressions, clicks and engagement by channel; CTR,
-- CPC, engagement rate; the definitions and formulas in §4.2; discussion point 16, which
-- channels can give data by integration, export or manual entry, is still open) and the
-- Marketing requirements (registration-to-lead rate for webinars and seminars; cost per
-- lead on actual spend; reach and conversion are results, not targets).
--
--   * campaign_channel_results: one row per campaign, channel and month, typed in by hand
--     (integration and import wait for discussion point 16). Five figures, each optional
--     because not every platform gives all of them: reach, impressions, clicks,
--     engagements, registrations. Saving the same channel and month again updates the row;
--     saving it with every figure empty removes it.
--   * The channel must be one of the campaign's channels; the month must fall within the
--     campaign's dates and not be after the current month (Manila).
--   * Who: anyone who can see the campaign sees its results (they are not budget data).
--     Entering them: campaigns.update, or campaigns.create on a campaign one owns or
--     created (interns included). No new permissions; the Administrator has none.
--   * When: while the campaign is approved, the same window as costs. Final figures are
--     entered before closing; a closed campaign does not change.
--   * The rates are worked out here, so every screen shows the same numbers:
--       engagement rate = engagements ÷ reach × 100 (the proposal's formula; reach or
--         impressions is to be confirmed by Marketing, so the screens label it)
--       click-through rate = clicks ÷ impressions × 100
--       cost per click = actual spend ÷ clicks (campaign level; only with budget access)
--       cost per lead = actual spend ÷ actual leads (closed campaigns; budget access)
--       registration-to-lead rate = actual leads ÷ registrations × 100 (closed campaigns)
--     A rate's totals count only the rows that have both of its figures.
--   * Change History: 'campaign.results_saved' / 'campaign.results_removed' name the
--     channel and month and the figures that changed (counts, not money).
--   * Saving results does not change the campaign's version (updated_at), like costs, so an
--     open edit form is not interrupted.


-- =======================================================================================
-- 1. The table
-- =======================================================================================
create table public.campaign_channel_results (
  id            uuid        primary key default gen_random_uuid(),
  campaign_id   uuid        not null references public.campaigns (id) on delete restrict,
  channel_list  text        not null default 'channels',
  channel_id    uuid        not null,
  month         date        not null,
  reach         integer,
  impressions   integer,
  clicks        integer,
  engagements   integer,
  registrations integer,
  created_at    timestamptz not null default now(),
  created_by    uuid        not null references public.profiles (id),
  updated_at    timestamptz not null default now(),
  updated_by    uuid        not null references public.profiles (id),

  constraint campaign_channel_results_channel_list check (channel_list = 'channels'),
  constraint campaign_channel_results_channel_fk foreign key (channel_list, channel_id)
    references public.list_items (list_key, id),
  constraint campaign_channel_results_month_check check (extract(day from month) = 1),
  constraint campaign_channel_results_counts_check check (
    coalesce(reach, 0) >= 0 and coalesce(impressions, 0) >= 0 and coalesce(clicks, 0) >= 0
    and coalesce(engagements, 0) >= 0 and coalesce(registrations, 0) >= 0),
  constraint campaign_channel_results_some_figure check (
    num_nonnulls(reach, impressions, clicks, engagements, registrations) > 0),
  constraint campaign_channel_results_one_per_month unique (campaign_id, channel_id, month)
);

create index campaign_channel_results_channel_idx
  on public.campaign_channel_results (channel_list, channel_id);

comment on table public.campaign_channel_results is
  'Results a campaign got on each of its channels, one row per month, typed in by hand '
  '(migration 29). Read and written only through the campaign functions.';
comment on column public.campaign_channel_results.month is
  'The first day of the month the figures are for.';
comment on column public.campaign_channel_results.reach is
  'Unique people reached on this channel in this month, as the platform reports it.';

alter table public.campaign_channel_results enable row level security;
revoke all on table public.campaign_channel_results from anon, authenticated, service_role;


-- =======================================================================================
-- 2. Helpers (not callable by clients)
-- =======================================================================================

-- Entering results: anyone who can edit any campaign, or a campaign creator on a campaign
-- they own or created.
create or replace function private.campaign_can_record_results(p_actor uuid, p_campaign public.campaigns)
returns boolean
language sql
stable
set search_path = ''
as $$
  select private.user_has_permission(p_actor, 'campaigns.update')
      or (private.user_has_permission(p_actor, 'campaigns.create')
          and p_actor in (p_campaign.owner_id, p_campaign.created_by));
$$;

-- A percentage rounded to 2 decimals; null when there is nothing to divide by.
create or replace function private.campaign_rate(p_part numeric, p_whole numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_whole > 0 and p_part is not null then round(p_part * 100 / p_whole, 2) end;
$$;

-- A count for the change history: 1,234 or 'none'.
create or replace function private.campaign_count_text(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(to_char(p_value::bigint, 'FM999,999,999,990'), 'none');
$$;

-- The results part of get_campaign: totals with their rates, totals by channel, and every
-- monthly row. Money-based rates only when p_see_budget.
create or replace function private.campaign_results(p_campaign public.campaigns, p_see_budget boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with r as (
    select x.*, i.name as channel_name
      from public.campaign_channel_results x
      join public.list_items i on i.id = x.channel_id
     where x.campaign_id = p_campaign.id
  ),
  t as (
    select coalesce(sum(reach), 0)         as reach,
           coalesce(sum(impressions), 0)   as impressions,
           coalesce(sum(clicks), 0)        as clicks,
           coalesce(sum(engagements), 0)   as engagements,
           coalesce(sum(registrations), 0) as registrations,
           sum(engagements) filter (where engagements is not null and reach is not null) as er_part,
           sum(reach)       filter (where engagements is not null and reach is not null) as er_whole,
           sum(clicks)      filter (where clicks is not null and impressions is not null) as ctr_part,
           sum(impressions) filter (where clicks is not null and impressions is not null) as ctr_whole,
           count(*) as entries,
           count(distinct month) as months
      from r
  ),
  s as (select actual from private.campaign_spend(p_campaign.id))
  select jsonb_build_object(
    'entries', t.entries,
    'months', t.months,
    'totals', jsonb_build_object(
      'reach', t.reach, 'impressions', t.impressions, 'clicks', t.clicks,
      'engagements', t.engagements, 'registrations', t.registrations,
      'engagement_rate', private.campaign_rate(t.er_part, t.er_whole),
      'click_through_rate', private.campaign_rate(t.ctr_part, t.ctr_whole),
      'cost_per_click', case when p_see_budget and t.clicks > 0
                             then round(s.actual / t.clicks, 2) end,
      'cost_per_lead', case when p_see_budget and p_campaign.status = 'closed'
                                 and p_campaign.actual_leads > 0
                            then round(p_campaign.actual_spend / p_campaign.actual_leads, 2) end,
      'registration_to_lead_rate',
        case when p_campaign.status = 'closed'
             then private.campaign_rate(p_campaign.actual_leads, t.registrations) end),
    'by_channel', coalesce((
      select jsonb_agg(jsonb_build_object(
               'channel', g.channel_name, 'reach', g.reach, 'impressions', g.impressions,
               'clicks', g.clicks, 'engagements', g.engagements,
               'registrations', g.registrations,
               'engagement_rate', private.campaign_rate(g.er_part, g.er_whole),
               'click_through_rate', private.campaign_rate(g.ctr_part, g.ctr_whole))
             order by lower(g.channel_name))
        from (select channel_name,
                     sum(reach) as reach, sum(impressions) as impressions, sum(clicks) as clicks,
                     sum(engagements) as engagements, sum(registrations) as registrations,
                     sum(engagements) filter (where engagements is not null and reach is not null) as er_part,
                     sum(reach)       filter (where engagements is not null and reach is not null) as er_whole,
                     sum(clicks)      filter (where clicks is not null and impressions is not null) as ctr_part,
                     sum(impressions) filter (where clicks is not null and impressions is not null) as ctr_whole
                from r group by channel_id, channel_name) g), '[]'),
    'rows', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'channel_id', r.channel_id, 'channel', r.channel_name,
               'month', to_char(r.month, 'YYYY-MM'),
               'reach', r.reach, 'impressions', r.impressions, 'clicks', r.clicks,
               'engagements', r.engagements, 'registrations', r.registrations,
               'engagement_rate', private.campaign_rate(r.engagements, r.reach),
               'click_through_rate', private.campaign_rate(r.clicks, r.impressions),
               'updated_by', p.display_name, 'updated_at', r.updated_at)
             order by r.month desc, lower(r.channel_name))
        from r left join public.profiles p on p.id = r.updated_by), '[]'))
  from t, s;
$$;

revoke all on function private.campaign_can_record_results(uuid, public.campaigns)
  from public, anon, authenticated;
revoke all on function private.campaign_rate(numeric, numeric) from public, anon, authenticated;
revoke all on function private.campaign_count_text(text) from public, anon, authenticated;
revoke all on function private.campaign_results(public.campaigns, boolean)
  from public, anon, authenticated;


-- =======================================================================================
-- 3. Saving results
-- =======================================================================================

-- Saves one channel's figures for one month. p_fields: channel_id, month ('YYYY-MM'), and
-- reach, impressions, clicks, engagements, registrations (whole numbers or null). Saving a
-- channel and month that already has figures replaces them; saving it with every figure
-- empty removes it. Returns the row's id, or null when removed or when nothing was there.
create or replace function public.save_campaign_results(
  p_campaign_id uuid, p_fields jsonb, p_request_id text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := (select auth.uid());
  c         public.campaigns;
  v_channel uuid;
  v_name    text;
  v_month   date;
  v_this    date := date_trunc('month', (now() at time zone 'Asia/Manila'))::date;
  v_new     jsonb := '{}';
  v_old     public.campaign_channel_results;
  v_changes jsonb := '{}';
  v_key     text;
  v_id      uuid;
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  c := private.campaign_for_change(v_actor, p_campaign_id);
  if not private.campaign_can_record_results(v_actor, c) then
    raise exception 'Not allowed to enter results on this campaign' using errcode = 'insufficient_privilege';
  end if;
  if c.status <> 'approved' then
    raise exception 'Results can be entered only while a campaign is approved'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'Invalid results' using errcode = 'invalid_parameter_value';
  end if;

  v_channel := private.campaign_uuid(p_fields -> 'channel_id', 'channel_id');
  if v_channel is null then
    raise exception 'Choose a channel' using errcode = 'invalid_parameter_value';
  end if;
  if p_fields -> 'month' is null or jsonb_typeof(p_fields -> 'month') = 'null' then
    raise exception 'Choose a month' using errcode = 'invalid_parameter_value';
  end if;
  if jsonb_typeof(p_fields -> 'month') <> 'string' or (p_fields ->> 'month') !~ '^\d{4}-(0[1-9]|1[0-2])$' then
    raise exception 'Invalid month' using errcode = 'invalid_parameter_value';
  end if;
  v_month := ((p_fields ->> 'month') || '-01')::date;

  foreach v_key in array array['reach', 'impressions', 'clicks', 'engagements', 'registrations'] loop
    v_new := v_new || jsonb_build_object(v_key, private.campaign_count(p_fields, v_key));
  end loop;

  select * into v_old from public.campaign_channel_results
   where campaign_id = c.id and channel_id = v_channel and month = v_month
   for update;
  select name into v_name from public.list_items where id = v_channel;

  -- Removing: every figure empty.
  if not exists (select 1 from jsonb_each(v_new) e where e.value <> 'null'::jsonb) then
    if v_old.id is null then
      return null;
    end if;
    delete from public.campaign_channel_results where id = v_old.id;
    foreach v_key in array array['reach', 'impressions', 'clicks', 'engagements', 'registrations'] loop
      if to_jsonb(v_old) -> v_key <> 'null'::jsonb then
        v_changes := v_changes || jsonb_build_object(v_key,
          jsonb_build_object('from', to_jsonb(v_old) -> v_key, 'to', null));
      end if;
    end loop;
    perform private.write_audit('user', v_actor, 'campaign.results_removed', 'campaign', c.id,
      'Results removed: ' || c.code || ' ' || c.name,
      v_changes || jsonb_build_object(
        'channel', jsonb_build_object('from', null, 'to', v_name),
        'month', jsonb_build_object('from', null, 'to', to_char(v_month, 'YYYY-MM'))),
      null, left(p_request_id, 100));
    return null;
  end if;

  if not exists (select 1 from public.campaign_list_items l
                  where l.campaign_id = c.id and l.list_key = 'channels' and l.item_id = v_channel) then
    raise exception 'Choose one of the campaign''s channels' using errcode = 'invalid_parameter_value';
  end if;
  if (c.start_date is not null and v_month < date_trunc('month', c.start_date)::date)
     or (c.end_date is not null and v_month > date_trunc('month', c.end_date)::date) then
    raise exception 'Choose a month within the campaign''s dates' using errcode = 'invalid_parameter_value';
  end if;
  if v_month > v_this then
    raise exception 'Results can''t be entered for a month that hasn''t started'
      using errcode = 'invalid_parameter_value';
  end if;
  if (v_new ->> 'reach')::bigint > (v_new ->> 'impressions')::bigint then
    raise exception 'Reach (unique people) can''t be more than impressions (times shown)'
      using errcode = 'invalid_parameter_value';
  end if;

  foreach v_key in array array['reach', 'impressions', 'clicks', 'engagements', 'registrations'] loop
    if (to_jsonb(v_old) -> v_key) is distinct from (v_new -> v_key)
       and not (v_old.id is null and v_new -> v_key = 'null'::jsonb) then
      v_changes := v_changes || jsonb_build_object(v_key,
        jsonb_build_object('from', case when v_old.id is null then null else to_jsonb(v_old) -> v_key end,
                           'to', v_new -> v_key));
    end if;
  end loop;
  if v_changes = '{}'::jsonb then
    return v_old.id;
  end if;

  if v_old.id is null then
    insert into public.campaign_channel_results
      (campaign_id, channel_id, month, reach, impressions, clicks, engagements, registrations,
       created_by, updated_by)
    values (c.id, v_channel, v_month, (v_new ->> 'reach')::integer, (v_new ->> 'impressions')::integer,
            (v_new ->> 'clicks')::integer, (v_new ->> 'engagements')::integer,
            (v_new ->> 'registrations')::integer, v_actor, v_actor)
    returning id into v_id;
  else
    update public.campaign_channel_results
       set reach = (v_new ->> 'reach')::integer, impressions = (v_new ->> 'impressions')::integer,
           clicks = (v_new ->> 'clicks')::integer, engagements = (v_new ->> 'engagements')::integer,
           registrations = (v_new ->> 'registrations')::integer,
           updated_at = now(), updated_by = v_actor
     where id = v_old.id
    returning id into v_id;
  end if;

  perform private.write_audit('user', v_actor, 'campaign.results_saved', 'campaign', c.id,
    'Results saved: ' || c.code || ' ' || c.name,
    v_changes || jsonb_build_object(
      'channel', jsonb_build_object('from', null, 'to', v_name),
      'month', jsonb_build_object('from', null, 'to', to_char(v_month, 'YYYY-MM'))),
    null, left(p_request_id, 100));
  return v_id;
end;
$$;

revoke all on function public.save_campaign_results(uuid, jsonb, text) from public, anon;
grant execute on function public.save_campaign_results(uuid, jsonb, text) to authenticated;


-- =======================================================================================
-- 4. The campaign page: results and can.record_results
--    (same signature as migration 28, plus 'results' and can.record_results)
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
      'change_owner', private.user_has_permission(v_actor, 'campaigns.update'))
  );
end;
$$;


-- =======================================================================================
-- 5. Change History: readable details for results events
--    (same signature as migrations 17, 19, 21, 23, 27 and 28, plus campaign.results_*)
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
  end;
$$;

revoke all on function private.audit_detail(text, jsonb) from public, anon, authenticated;
