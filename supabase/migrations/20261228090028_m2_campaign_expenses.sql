-- Migration 28: Campaigns, spend against budget (tracker M2-4, slice 1 of the rest of
-- Campaigns; product owner's go-ahead 2026-12-28).
--
-- Sources: the Marketing requirements (post-campaign review includes spend; "campaign spend
-- reaches 90% of budget" alert; budget utilization = actual spend ÷ budget × 100; people
-- who can't see a campaign's budget don't see its spend) and the proposal (committed and
-- actual costs; eight example expense categories).
--
--   * campaign_expenses: one row per cost: category (from the new Expense categories list),
--     committed or actual, amount in the campaign's currency, date, short description, who
--     recorded it. Never deleted: a mistake is voided with a reason. A committed cost is
--     marked as paid when it is paid, which makes it an actual cost (no double counting).
--   * Who: seeing spend follows budget visibility (campaign_budget_visible); recording,
--     marking paid and voiding follow campaign_can_set_budget. No new permissions. Interns
--     have neither.
--   * When: costs are recorded while the campaign is approved (from approval until close).
--   * Closing: the review's actual spend is the total of the recorded actual costs.
--   * The 90% alert is worked out by the screens from the totals get_campaign and
--     list_campaigns return (committed + actual against the budget). On screen only: the
--     application sends no email. Notifications come with that module.
--   * Change History: cost events ('campaign.expense_*') name the category and kind, never
--     an amount or the description, like budgets.
--   * Expense categories: the proposal's 8 examples as starting values, editable on
--     Settings & Lists, to be confirmed with Finance (task M0-3).


-- =======================================================================================
-- 1. The Expense categories list and its starting values
-- =======================================================================================
insert into public.lists (key, name, description, sort_order) values
  ('expense_categories', 'Expense categories',
   'Kinds of campaign cost. Starting values: the proposal''s examples, to be confirmed with '
   'Finance (task M0-3).', 8)
on conflict (key) do nothing;

-- Added only where the list does not have the name yet (case ignored, retired items
-- included). No change-history entries: reference data, like migrations 22 and 26.
insert into public.list_items (list_key, name)
select 'expense_categories', v.name
from (values
  ('Advertising and promotions'),
  ('Events and exhibitions'),
  ('Webinars and seminars'),
  ('Content and creative production'),
  ('Agency and outsourcing'),
  ('Marketing software and subscriptions'),
  ('Sponsorships'),
  ('Other marketing expenses')
) as v (name)
where not exists (
  select 1 from public.list_items i
  where i.list_key = 'expense_categories' and lower(i.name) = lower(v.name)
);


-- =======================================================================================
-- 2. The table
-- =======================================================================================
create table public.campaign_expenses (
  id            uuid          primary key default gen_random_uuid(),
  campaign_id   uuid          not null references public.campaigns (id) on delete restrict,
  category_list text          not null default 'expense_categories',
  category_id   uuid          not null,
  kind          text          not null,
  amount        numeric(14,2) not null,
  spent_on      date          not null,
  description   text          not null,
  created_at    timestamptz   not null default now(),
  created_by    uuid          not null references public.profiles (id),
  paid_at       timestamptz,
  paid_by       uuid          references public.profiles (id),
  voided_at     timestamptz,
  voided_by     uuid          references public.profiles (id),
  void_reason   text,

  constraint campaign_expenses_category_list check (category_list = 'expense_categories'),
  constraint campaign_expenses_category_fk foreign key (category_list, category_id)
    references public.list_items (list_key, id),
  constraint campaign_expenses_kind_check check (kind in ('committed', 'actual')),
  constraint campaign_expenses_amount_check check (amount > 0 and amount <= 999999999999.99),
  constraint campaign_expenses_description_check
    check (description = btrim(description) and char_length(description) between 1 and 200),
  constraint campaign_expenses_paid_consistent check ((paid_at is null) = (paid_by is null)),
  constraint campaign_expenses_paid_is_actual check (paid_at is null or kind = 'actual'),
  constraint campaign_expenses_void_consistent check (
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and voided_by is not null
        and char_length(btrim(void_reason)) between 1 and 1000))
);

create index campaign_expenses_campaign_idx on public.campaign_expenses (campaign_id, spent_on);
create index campaign_expenses_category_idx on public.campaign_expenses (category_list, category_id);

comment on table public.campaign_expenses is
  'Costs recorded against a campaign''s budget (migration 28). Never deleted: voided with a '
  'reason. Read and written only through the campaign functions.';
comment on column public.campaign_expenses.kind is
  'committed: agreed but not yet paid; actual: paid or invoiced. Marking a committed cost as '
  'paid turns it into an actual cost.';
comment on column public.campaign_expenses.amount is
  'In the campaign''s currency. Never written to the change history.';

alter table public.campaign_expenses enable row level security;
revoke all on table public.campaign_expenses from anon, authenticated, service_role;


-- =======================================================================================
-- 3. Helpers (not callable by clients)
-- =======================================================================================

-- Committed and actual totals of a campaign's costs that are not voided.
create or replace function private.campaign_spend(p_campaign_id uuid)
returns table (committed numeric, actual numeric)
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(e.amount) filter (where e.kind = 'committed'), 0),
         coalesce(sum(e.amount) filter (where e.kind = 'actual'), 0)
    from public.campaign_expenses e
   where e.campaign_id = p_campaign_id and e.voided_at is null;
$$;

-- Loads a cost and its campaign for a change, and checks the caller may change it now.
create or replace function private.expense_for_change(p_actor uuid, p_expense_id uuid)
returns public.campaign_expenses
language plpgsql
set search_path = ''
as $$
declare
  e public.campaign_expenses;
  c public.campaigns;
begin
  select * into e from public.campaign_expenses where id = p_expense_id for update;
  if not found then
    raise exception 'Cost not found' using errcode = 'no_data_found';
  end if;
  c := private.campaign_for_change(p_actor, e.campaign_id);
  if not private.campaign_budget_visible(p_actor, c.owner_id, c.created_by) then
    raise exception 'Cost not found' using errcode = 'no_data_found';
  end if;
  if not private.campaign_can_set_budget(p_actor, c.owner_id, c.created_by) then
    raise exception 'Not allowed to record spend on this campaign' using errcode = 'insufficient_privilege';
  end if;
  if c.status <> 'approved' then
    raise exception 'Spend can be recorded only while a campaign is approved'
      using errcode = 'invalid_parameter_value';
  end if;
  if e.voided_at is not null then
    raise exception 'This cost is already voided' using errcode = 'invalid_parameter_value';
  end if;
  return e;
end;
$$;

-- The change-history entry for a cost: category and kind, never the amount or description.
create or replace function private.write_expense_audit(
  p_actor uuid, p_campaign_id uuid, p_action text, p_summary text, p_changes jsonb,
  p_request_id text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  c public.campaigns;
begin
  select * into c from public.campaigns where id = p_campaign_id;
  perform private.write_audit('user', p_actor, p_action, 'campaign', p_campaign_id,
    p_summary || ': ' || c.code || ' ' || c.name, p_changes, null, left(p_request_id, 100));
end;
$$;

revoke all on function private.campaign_spend(uuid) from public, anon, authenticated;
revoke all on function private.expense_for_change(uuid, uuid) from public, anon, authenticated;
revoke all on function private.write_expense_audit(uuid, uuid, text, text, jsonb, text)
  from public, anon, authenticated;


-- =======================================================================================
-- 4. Recording, marking paid and voiding costs
-- =======================================================================================

-- Adds a cost. p_fields: category_id, kind ('committed' | 'actual'), amount, spent_on
-- (YYYY-MM-DD), description. Returns the new cost's id.
create or replace function public.add_campaign_expense(
  p_campaign_id uuid, p_fields jsonb, p_request_id text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor    uuid := (select auth.uid());
  c          public.campaigns;
  v_category uuid;
  v_kind     text;
  v_amount   numeric;
  v_date     date;
  v_desc     text;
  v_missing  text[] := '{}';
  v_id       uuid;
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  c := private.campaign_for_change(v_actor, p_campaign_id);
  if not private.campaign_budget_visible(v_actor, c.owner_id, c.created_by)
     or not private.campaign_can_set_budget(v_actor, c.owner_id, c.created_by) then
    raise exception 'Not allowed to record spend on this campaign' using errcode = 'insufficient_privilege';
  end if;
  if c.status <> 'approved' then
    raise exception 'Spend can be recorded only while a campaign is approved'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'Invalid cost' using errcode = 'invalid_parameter_value';
  end if;

  v_category := private.campaign_list_item('expense_categories', p_fields -> 'category_id',
                                           'category_id', null);
  v_kind := private.campaign_text(p_fields, 'kind', 20);
  v_amount := private.campaign_money(p_fields, 'amount');
  v_date := private.campaign_date(p_fields, 'spent_on');
  v_desc := private.campaign_text(p_fields, 'description', 200);

  if v_category is null then v_missing := array_append(v_missing, 'category'::text); end if;
  if v_kind is null then v_missing := array_append(v_missing, 'committed or actual'::text); end if;
  if v_amount is null then v_missing := array_append(v_missing, 'amount'::text); end if;
  if v_date is null then v_missing := array_append(v_missing, 'date'::text); end if;
  if v_desc is null then v_missing := array_append(v_missing, 'description'::text); end if;
  if v_missing <> '{}' then
    raise exception 'Complete the cost: %', array_to_string(v_missing, ', ')
      using errcode = 'invalid_parameter_value';
  end if;
  if v_kind not in ('committed', 'actual') then
    raise exception 'Choose committed or actual' using errcode = 'invalid_parameter_value';
  end if;
  if v_amount = 0 then
    raise exception 'Enter an amount more than 0' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.campaign_expenses
    (campaign_id, category_id, kind, amount, spent_on, description, created_by)
  values (c.id, v_category, v_kind, v_amount, v_date, v_desc, v_actor)
  returning id into v_id;

  perform private.write_expense_audit(v_actor, c.id, 'campaign.expense_added', 'Cost added',
    jsonb_build_object(
      'category', jsonb_build_object('from', null,
                    'to', (select name from public.list_items where id = v_category)),
      'kind', jsonb_build_object('from', null, 'to', v_kind)),
    p_request_id);
  return v_id;
end;
$$;

-- Marks a committed cost as paid: it becomes an actual cost. p_fields: spent_on (the date
-- paid, required) and amount (optional: the amount paid, when it differs).
create or replace function public.mark_campaign_expense_paid(
  p_expense_id uuid, p_fields jsonb, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := (select auth.uid());
  e        public.campaign_expenses;
  v_amount numeric;
  v_date   date;
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  e := private.expense_for_change(v_actor, p_expense_id);
  if e.kind <> 'committed' then
    raise exception 'Only a committed cost can be marked as paid' using errcode = 'invalid_parameter_value';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'Invalid payment' using errcode = 'invalid_parameter_value';
  end if;
  v_date := private.campaign_date(p_fields, 'spent_on');
  v_amount := coalesce(private.campaign_money(p_fields, 'amount'), e.amount);
  if v_date is null then
    raise exception 'Enter the date paid' using errcode = 'invalid_parameter_value';
  end if;
  if v_amount = 0 then
    raise exception 'Enter an amount more than 0' using errcode = 'invalid_parameter_value';
  end if;

  update public.campaign_expenses
     set kind = 'actual', amount = v_amount, spent_on = v_date, paid_at = now(), paid_by = v_actor
   where id = e.id;

  perform private.write_expense_audit(v_actor, e.campaign_id, 'campaign.expense_paid',
    'Cost marked as paid',
    jsonb_build_object(
      'category', jsonb_build_object('from', null,
                    'to', (select name from public.list_items where id = e.category_id)),
      'kind', jsonb_build_object('from', 'committed', 'to', 'actual')),
    p_request_id);
  return true;
end;
$$;

-- Voids a cost with a reason. It stays on the campaign, shown as voided, and stops counting.
create or replace function public.void_campaign_expense(
  p_expense_id uuid, p_reason text, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := (select auth.uid());
  e        public.campaign_expenses;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  e := private.expense_for_change(v_actor, p_expense_id);
  if v_reason is null then
    raise exception 'Enter a reason for voiding' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_reason) > 1000 then
    raise exception 'The reason can be up to 1000 characters' using errcode = 'invalid_parameter_value';
  end if;

  update public.campaign_expenses
     set voided_at = now(), voided_by = v_actor, void_reason = v_reason
   where id = e.id;

  perform private.write_expense_audit(v_actor, e.campaign_id, 'campaign.expense_voided',
    'Cost voided',
    jsonb_build_object(
      'category', jsonb_build_object('from', null,
                    'to', (select name from public.list_items where id = e.category_id)),
      'kind', jsonb_build_object('from', null, 'to', e.kind),
      'note', jsonb_build_object('from', null, 'to', v_reason)),
    p_request_id);
  return true;
end;
$$;

revoke all on function public.add_campaign_expense(uuid, jsonb, text) from public, anon;
revoke all on function public.mark_campaign_expense_paid(uuid, jsonb, text) from public, anon;
revoke all on function public.void_campaign_expense(uuid, text, text) from public, anon;
grant execute on function public.add_campaign_expense(uuid, jsonb, text) to authenticated;
grant execute on function public.mark_campaign_expense_paid(uuid, jsonb, text) to authenticated;
grant execute on function public.void_campaign_expense(uuid, text, text) to authenticated;


-- =======================================================================================
-- 5. Closing: actual spend comes from the recorded actual costs
--    (same signature and rules as migration 23; p_review's actual_spend is no longer read)
-- =======================================================================================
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
  -- Actual spend: the total of the recorded actual costs (migration 28). Not typed.
  select s.actual into v_spend from private.campaign_spend(c.id) s;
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


-- =======================================================================================
-- 6. Reads: totals in the list (for the 90% tag) and costs on the campaign page
-- =======================================================================================
drop function public.list_campaigns(text, text, uuid, uuid, boolean, integer, integer);

-- Same arguments as migration 23, plus spend_used (committed + actual, not voided) where
-- the caller may see the budget.
create function public.list_campaigns(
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
  spend_used     numeric,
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
         case when bv.visible then (select s.committed + s.actual from private.campaign_spend(c.id) s) end,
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


revoke all on function public.list_campaigns(text, text, uuid, uuid, boolean, integer, integer) from public, anon;
grant execute on function public.list_campaigns(text, text, uuid, uuid, boolean, integer, integer) to authenticated;

-- Same signature as migration 23, plus 'spend' (totals and costs, only with budget access)
-- and can.record_spend.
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
      'change_owner', private.user_has_permission(v_actor, 'campaigns.update'))
  );
end;
$$;


-- Same signature as migration 24, plus the Expense categories list.
create or replace function public.list_campaign_options()
returns table (list_key text, id uuid, name text, code text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null
     or not (private.user_has_permission(v_actor, 'campaigns.view')
             or private.user_has_permission(v_actor, 'campaigns.view_own')
             or private.user_has_permission(v_actor, 'campaigns.create')) then
    raise exception 'Not allowed: campaigns.view is required' using errcode = 'insufficient_privilege';
  end if;

  return query
  select i.list_key, i.id, i.name, i.code
  from public.list_items i
  where i.status = 'active'
    and i.list_key in ('brands', 'campaign_types', 'currencies', 'channels', 'industries', 'regions',
                       'expense_categories')
  order by i.list_key, lower(i.name), i.id;
end;
$$;


-- =======================================================================================
-- 7. Change History: readable details for cost events
--    (same signature as migrations 17, 19, 21, 23 and 27, plus campaign.expense_*)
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
  end;
$$;

revoke all on function private.audit_detail(text, jsonb) from public, anon, authenticated;
