-- Migration 30: values typed in from a form, and duplicate checks on the lists (Marketing
-- team's request of 2026-12-28; product owner's go-ahead the same day).
--
-- Marketing asked that the campaign (and later lead) fields Brand, Campaign type, Channels,
-- and the other list fields accept values that are not on the list yet, and that the system
-- catch values that mean the same thing ("fb" and "Facebook") so reports stay accurate.
--
--   * Adding from a form: anyone who can create or edit campaigns adds a value to Brands,
--     Campaign types, Channels, Industries or Regions while filling in a campaign
--     (add_list_value). Currencies (codes that money depends on) and Expense categories (to be
--     confirmed with Finance, task M0-3) stay fixed. A value added this way can be used at
--     once, by everyone, and is marked "needs review".
--   * Before adding, the value is compared with the list: the same name (capitals and spaces
--     ignored) or a known other name is used instead, never added again; a similar one
--     (punctuation, singular or plural, a small typo, one name containing the other) is
--     offered first, and the person chooses.
--   * Review (new permission lists.review: Administrator, Marketing Director, Marketing
--     Manager): on Settings & Lists, keep a new value, merge it into an existing one, or mark
--     two values flagged as possible duplicates as not the same.
--   * Merging moves everything that uses the value to the one kept (campaign brand and type,
--     channels, industries and regions, channel results; past and closed campaigns
--     included), retires the merged value, and keeps its name as an "other name" of the kept
--     one, so typing it again finds the kept value. A person always decides: nothing is
--     merged automatically.
--   * Change History: list_item.created (from a form, "needs review"), list_item.kept,
--     list_item.merged, list_item.marked_distinct.


-- =======================================================================================
-- 1. The permission
-- =======================================================================================
insert into public.permissions (key, module, action, description, label) values
  ('lists.review', 'lists', 'review',
   'See the lists, and keep or merge values added from forms and values that may be duplicates.',
   'Review list values')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from (values ('administrator'), ('marketing_director'), ('marketing_manager')) as v (role_key)
join public.roles r on r.key = v.role_key
join public.permissions p on p.key = 'lists.review'
on conflict do nothing;


-- =======================================================================================
-- 2. Columns and tables
-- =======================================================================================
alter table public.list_items
  add column needs_review boolean not null default false,
  add column merged_into  uuid;

alter table public.list_items
  add constraint list_items_merged_into_fk foreign key (list_key, merged_into)
    references public.list_items (list_key, id),
  add constraint list_items_merged_retired check (merged_into is null or status = 'retired'),
  add constraint list_items_merged_not_self check (merged_into is distinct from id);

comment on column public.list_items.needs_review is
  'True for a value added from a form until a list reviewer keeps or merges it (migration 30).';
comment on column public.list_items.merged_into is
  'The value this one was merged into; it is then retired and its name is an other name of '
  'that value (migration 30).';

-- Other names of a value: typing one finds the value instead of adding a duplicate.
create table public.list_item_aliases (
  id         uuid        primary key default gen_random_uuid(),
  list_key   text        not null,
  item_id    uuid        not null,
  alias      text        not null,
  alias_key  text        not null,
  created_at timestamptz not null default now(),
  created_by uuid        references public.profiles (id),

  constraint list_item_aliases_item_fk foreign key (list_key, item_id)
    references public.list_items (list_key, id),
  constraint list_item_aliases_alias_length check (char_length(alias) between 1 and 100),
  constraint list_item_aliases_key_unique unique (list_key, alias_key)
);

create index list_item_aliases_item_idx on public.list_item_aliases (list_key, item_id);

comment on table public.list_item_aliases is
  'Other names of a list value, kept from merges (migration 30). alias_key is the name '
  'compared without capitals, spaces or punctuation.';

-- Pairs a reviewer said are not the same, so they are not flagged again.
create table public.list_item_distinct_pairs (
  list_key   text        not null,
  item_a     uuid        not null,
  item_b     uuid        not null,
  decided_at timestamptz not null default now(),
  decided_by uuid        references public.profiles (id),

  primary key (list_key, item_a, item_b),
  constraint list_item_distinct_pairs_order check (item_a < item_b),
  constraint list_item_distinct_pairs_a_fk foreign key (list_key, item_a)
    references public.list_items (list_key, id),
  constraint list_item_distinct_pairs_b_fk foreign key (list_key, item_b)
    references public.list_items (list_key, id)
);

comment on table public.list_item_distinct_pairs is
  'Two values of a list that a reviewer marked as not the same (migration 30).';

alter table public.list_item_aliases enable row level security;
alter table public.list_item_distinct_pairs enable row level security;
revoke all on table public.list_item_aliases from anon, authenticated, service_role;
revoke all on table public.list_item_distinct_pairs from anon, authenticated, service_role;
grant select on table public.list_item_aliases to authenticated;

-- Reviewers read the lists like people with settings.view.
create policy "lists: read with lists.review"
  on public.lists for select to authenticated
  using ((select public.has_permission('lists.review')));

create policy "list_items: read with lists.review"
  on public.list_items for select to authenticated
  using ((select public.has_permission('lists.review')));

create policy "list_item_aliases: read with settings.view or lists.review"
  on public.list_item_aliases for select to authenticated
  using ((select public.has_permission('settings.view'))
         or (select public.has_permission('lists.review')));


-- =======================================================================================
-- 3. Comparing values (not callable by clients)
-- =======================================================================================

-- Lists people may add to from a form, and whose values can be merged.
create or replace function private.list_accepts_form_values(p_list_key text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_list_key in ('brands', 'campaign_types', 'channels', 'industries', 'regions');
$$;

-- A name compared without capitals, spaces or punctuation ("E-mail" and "email" match).
create or replace function private.list_value_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '', 'g'), ''),
                  lower(btrim(coalesce(p_name, ''))));
$$;

-- The key without a plural "s" ("webinars" and "webinar" match).
create or replace function private.list_value_stem(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when char_length(p_key) > 3 and right(p_key, 1) = 's' then left(p_key, -1) else p_key end;
$$;

-- How many letters must change to turn one text into the other (Levenshtein).
create or replace function private.text_distance(p_a text, p_b text)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  la   integer := char_length(p_a);
  lb   integer := char_length(p_b);
  prev integer[];
  cur  integer[];
  i    integer;
  j    integer;
begin
  if la = 0 then return lb; end if;
  if lb = 0 then return la; end if;
  prev := array(select generate_series(0, lb));
  for i in 1 .. la loop
    cur := array[i];
    for j in 1 .. lb loop
      cur := cur || least(cur[j] + 1, prev[j + 1] + 1,
                          prev[j] + case when substr(p_a, i, 1) = substr(p_b, j, 1) then 0 else 1 end);
    end loop;
    prev := cur;
  end loop;
  return prev[lb + 1];
end;
$$;

-- Why two keys look alike, or null. Ranks: same, plural, spelling, contains.
create or replace function private.list_value_likeness(p_a text, p_b text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_a = p_b then 'same'
    when private.list_value_stem(p_a) = private.list_value_stem(p_b) then 'plural'
    when least(char_length(p_a), char_length(p_b)) >= 4
         and abs(char_length(p_a) - char_length(p_b)) <= 2
         and private.text_distance(p_a, p_b)
             <= case when least(char_length(p_a), char_length(p_b)) >= 8 then 2 else 1 end
      then 'spelling'
    when least(char_length(p_a), char_length(p_b)) >= 3
         and (strpos(p_a, p_b) > 0 or strpos(p_b, p_a) > 0) then 'contains'
  end;
$$;

-- Values of a list that look like p_name: active, not p_exclude. Other names count as the
-- value they belong to.
create or replace function private.list_value_matches(p_list_key text, p_name text, p_exclude uuid)
returns table (id uuid, name text, reason text)
language sql
stable
set search_path = ''
as $$
  with k as (select private.list_value_key(p_name) as k),
  m as (
    select i.id, i.name, 'other_name'::text as reason, 0 as rank
      from public.list_item_aliases a
      join public.list_items i on i.id = a.item_id
     where a.list_key = p_list_key and a.alias_key = (select k from k) and i.status = 'active'
    union all
    select i.id, i.name, l.reason,
           case l.reason when 'same' then 1 when 'plural' then 2 when 'spelling' then 3 else 4 end
      from public.list_items i
      cross join lateral (select private.list_value_likeness(private.list_value_key(i.name),
                                                             (select k from k)) as reason) l
     where i.list_key = p_list_key and i.status = 'active' and l.reason is not null
  )
  select distinct on (m.id) m.id, m.name, m.reason
    from m
   where m.id is distinct from p_exclude
   order by m.id, m.rank;
$$;

-- Who may review: lists.review, or lists.update (the Administrator's list rights).
create or replace function private.require_list_reviewer()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null or not public.current_user_can_act()
     or not (private.user_has_permission(v_actor, 'lists.review')
             or private.user_has_permission(v_actor, 'lists.update')) then
    raise exception 'Not allowed: lists.review is required' using errcode = 'insufficient_privilege';
  end if;
  return v_actor;
end;
$$;

revoke all on function private.list_accepts_form_values(text) from public, anon, authenticated;
revoke all on function private.list_value_key(text) from public, anon, authenticated;
revoke all on function private.list_value_stem(text) from public, anon, authenticated;
revoke all on function private.text_distance(text, text) from public, anon, authenticated;
revoke all on function private.list_value_likeness(text, text) from public, anon, authenticated;
revoke all on function private.list_value_matches(text, text, uuid) from public, anon, authenticated;
revoke all on function private.require_list_reviewer() from public, anon, authenticated;


-- =======================================================================================
-- 4. Adding a value from a form
-- =======================================================================================

-- Adds p_name to a list from a form, unless the list has it already. Returns
--   {result: 'exists', id, name}       the same name (capitals and spaces ignored): use it
--   {result: 'other_name', id, name}   p_name is a known other name of that value: use it
--   {result: 'similar', matches: [{id, name, reason}]}   only when p_force is false
--   {result: 'added', id, name}        added, marked "needs review"
create or replace function public.add_list_value(
  p_list_key text, p_name text, p_force boolean default false, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_list  public.lists;
  v_name  text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_item  public.list_items;
  v_into  public.list_items;
  v_match jsonb;
  v_id    uuid;
begin
  if v_actor is null or not public.current_user_can_act()
     or not (private.user_has_permission(v_actor, 'campaigns.create')
             or private.user_has_permission(v_actor, 'campaigns.update')) then
    raise exception 'Not allowed to add list values' using errcode = 'insufficient_privilege';
  end if;
  select * into v_list from public.lists where key = p_list_key;
  if not found then
    raise exception 'List not found' using errcode = 'no_data_found';
  end if;
  if not private.list_accepts_form_values(p_list_key) then
    raise exception 'Values can''t be added to % from a form', v_list.name
      using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_name) not between 1 and 100 then
    raise exception 'Enter a name of 1 to 100 characters' using errcode = 'invalid_parameter_value';
  end if;

  -- The same name, capitals ignored, retired values included.
  select * into v_item from public.list_items where list_key = p_list_key and lower(name) = lower(v_name);
  if found then
    if v_item.status = 'active' then
      return jsonb_build_object('result', 'exists', 'id', v_item.id, 'name', v_item.name);
    end if;
    if v_item.merged_into is not null then
      select * into v_into from public.list_items where id = v_item.merged_into;
      if v_into.status = 'active' then
        return jsonb_build_object('result', 'other_name', 'id', v_into.id, 'name', v_into.name);
      end if;
    end if;
    raise exception '"%" was retired from %. Choose another value, or ask a list reviewer to restore it',
      v_item.name, v_list.name using errcode = 'invalid_parameter_value';
  end if;

  -- A known other name.
  select i.* into v_item
    from public.list_item_aliases a join public.list_items i on i.id = a.item_id
   where a.list_key = p_list_key and a.alias_key = private.list_value_key(v_name) and i.status = 'active';
  if found then
    return jsonb_build_object('result', 'other_name', 'id', v_item.id, 'name', v_item.name);
  end if;

  if not coalesce(p_force, false) then
    select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'reason', m.reason)
                     order by case m.reason when 'same' then 1 when 'plural' then 2
                                            when 'spelling' then 3 else 4 end, lower(m.name))
      into v_match
      from (select * from private.list_value_matches(p_list_key, v_name, null) limit 5) m;
    if v_match is not null then
      return jsonb_build_object('result', 'similar', 'matches', v_match);
    end if;
  end if;

  insert into public.list_items (list_key, name, needs_review, created_by, updated_by)
  values (p_list_key, v_name, true, v_actor, v_actor)
  returning id into v_id;

  perform private.write_audit(
    'user', v_actor, 'list_item.created', 'list_item', v_id,
    'List item added to ' || v_list.name || ' from a form',
    jsonb_build_object('name', jsonb_build_object('from', null, 'to', v_name),
                       'needs_review', jsonb_build_object('from', null, 'to', true)),
    null, left(p_request_id, 100));
  return jsonb_build_object('result', 'added', 'id', v_id, 'name', v_name);
end;
$$;

revoke all on function public.add_list_value(text, text, boolean, text) from public, anon;
grant execute on function public.add_list_value(text, text, boolean, text) to authenticated;


-- =======================================================================================
-- 5. Review: keep, merge, mark as not the same
-- =======================================================================================

-- Keeps a value added from a form as it is. Returns false when it was not waiting.
create or replace function public.keep_list_value(p_item_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_list_reviewer();
  v_item  public.list_items;
begin
  select * into v_item from public.list_items where id = p_item_id for update;
  if not found then
    raise exception 'List item not found' using errcode = 'no_data_found';
  end if;
  if not v_item.needs_review then
    return false;
  end if;
  update public.list_items set needs_review = false, updated_by = v_actor where id = p_item_id;
  perform private.write_audit(
    'user', v_actor, 'list_item.kept', 'list_item', p_item_id,
    'List item kept in ' || (select l.name from public.lists l where l.key = v_item.list_key),
    jsonb_build_object('name', jsonb_build_object('from', v_item.name, 'to', v_item.name)),
    null, left(p_request_id, 100));
  return true;
end;
$$;

-- Merges p_item_id into p_into_id (same list): everything that uses it moves to the kept
-- value, it is retired, and its name (and its own other names) become other names of the kept
-- value. Returns {campaigns, results}: how many campaigns and channel results moved.
create or replace function public.merge_list_value(
  p_item_id uuid, p_into_id uuid, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor     uuid := private.require_list_reviewer();
  v_from      public.list_items;
  v_into      public.list_items;
  v_campaigns integer := 0;
  v_results   integer := 0;
  r           record;
begin
  if p_item_id = p_into_id then
    raise exception 'Choose a different value to merge into' using errcode = 'invalid_parameter_value';
  end if;
  -- Lock both in a fixed order.
  perform 1 from public.list_items where id in (p_item_id, p_into_id) order by id for update;
  select * into v_from from public.list_items where id = p_item_id;
  select * into v_into from public.list_items where id = p_into_id;
  if v_from.id is null or v_into.id is null then
    raise exception 'List item not found' using errcode = 'no_data_found';
  end if;
  if v_from.list_key <> v_into.list_key then
    raise exception 'Both values must be in the same list' using errcode = 'invalid_parameter_value';
  end if;
  if not private.list_accepts_form_values(v_from.list_key) then
    raise exception 'Values in this list can''t be merged' using errcode = 'invalid_parameter_value';
  end if;
  if v_from.merged_into is not null then
    raise exception '"%" is already merged', v_from.name using errcode = 'invalid_parameter_value';
  end if;
  if v_into.status <> 'active' then
    raise exception 'Merge into an active value' using errcode = 'invalid_parameter_value';
  end if;

  -- Campaigns: brand and type.
  if v_from.list_key = 'brands' then
    update public.campaigns set brand_id = v_into.id, updated_by = v_actor where brand_id = v_from.id;
    get diagnostics v_campaigns = row_count;
  elsif v_from.list_key = 'campaign_types' then
    update public.campaigns set campaign_type_id = v_into.id, updated_by = v_actor
     where campaign_type_id = v_from.id;
    get diagnostics v_campaigns = row_count;
  else
    -- Channels, industries, regions: the campaign keeps one tag for the kept value.
    select count(*) into v_campaigns from public.campaign_list_items
     where list_key = v_from.list_key and item_id = v_from.id;
    insert into public.campaign_list_items (campaign_id, list_key, item_id)
    select campaign_id, list_key, v_into.id from public.campaign_list_items
     where list_key = v_from.list_key and item_id = v_from.id
    on conflict do nothing;
    delete from public.campaign_list_items where list_key = v_from.list_key and item_id = v_from.id;
  end if;

  -- Channel results: a month that both values have is added together into one entry.
  if v_from.list_key = 'channels' then
    for r in select * from public.campaign_channel_results where channel_id = v_from.id for update loop
      v_results := v_results + 1;
      if exists (select 1 from public.campaign_channel_results
                  where campaign_id = r.campaign_id and channel_id = v_into.id and month = r.month) then
        update public.campaign_channel_results t
           set reach         = case when t.reach is null and r.reach is null then null
                                    else coalesce(t.reach, 0) + coalesce(r.reach, 0) end,
               impressions   = case when t.impressions is null and r.impressions is null then null
                                    else coalesce(t.impressions, 0) + coalesce(r.impressions, 0) end,
               clicks        = case when t.clicks is null and r.clicks is null then null
                                    else coalesce(t.clicks, 0) + coalesce(r.clicks, 0) end,
               engagements   = case when t.engagements is null and r.engagements is null then null
                                    else coalesce(t.engagements, 0) + coalesce(r.engagements, 0) end,
               registrations = case when t.registrations is null and r.registrations is null then null
                                    else coalesce(t.registrations, 0) + coalesce(r.registrations, 0) end,
               updated_at = now(), updated_by = v_actor
         where t.campaign_id = r.campaign_id and t.channel_id = v_into.id and t.month = r.month;
        delete from public.campaign_channel_results where id = r.id;
      else
        update public.campaign_channel_results
           set channel_id = v_into.id, updated_at = now(), updated_by = v_actor
         where id = r.id;
      end if;
    end loop;
  end if;

  -- The merged value: retired, pointing at the kept one; its names become other names.
  update public.list_items
     set status = 'retired', retired_at = now(), retired_by = v_actor, merged_into = v_into.id,
         needs_review = false, updated_by = v_actor
   where id = v_from.id;
  update public.list_item_aliases set item_id = v_into.id
   where list_key = v_from.list_key and item_id = v_from.id;
  insert into public.list_item_aliases (list_key, item_id, alias, alias_key, created_by)
  values (v_from.list_key, v_into.id, v_from.name, private.list_value_key(v_from.name), v_actor)
  on conflict (list_key, alias_key) do update set item_id = excluded.item_id;
  delete from public.list_item_distinct_pairs
   where list_key = v_from.list_key and v_from.id in (item_a, item_b);

  perform private.write_audit(
    'user', v_actor, 'list_item.merged', 'list_item', v_from.id,
    'List item merged in ' || (select l.name from public.lists l where l.key = v_from.list_key),
    jsonb_build_object(
      'name', jsonb_build_object('from', v_from.name, 'to', v_into.name),
      'campaigns', jsonb_build_object('from', null, 'to', v_campaigns),
      'results', jsonb_build_object('from', null, 'to', v_results)),
    null, left(p_request_id, 100));
  return jsonb_build_object('campaigns', v_campaigns, 'results', v_results);
end;
$$;

-- Marks two values flagged as possible duplicates as not the same.
create or replace function public.mark_list_values_distinct(
  p_item_id uuid, p_other_id uuid, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_list_reviewer();
  v_a     public.list_items;
  v_b     public.list_items;
begin
  select * into v_a from public.list_items where id = least(p_item_id, p_other_id);
  select * into v_b from public.list_items where id = greatest(p_item_id, p_other_id);
  if v_a.id is null or v_b.id is null then
    raise exception 'List item not found' using errcode = 'no_data_found';
  end if;
  if v_a.id = v_b.id or v_a.list_key <> v_b.list_key then
    raise exception 'Choose two values of the same list' using errcode = 'invalid_parameter_value';
  end if;
  insert into public.list_item_distinct_pairs (list_key, item_a, item_b, decided_by)
  values (v_a.list_key, v_a.id, v_b.id, v_actor)
  on conflict do nothing;
  if not found then
    return false;
  end if;
  perform private.write_audit(
    'user', v_actor, 'list_item.marked_distinct', 'list_item', p_item_id,
    'List items marked as not the same in ' || (select l.name from public.lists l where l.key = v_a.list_key),
    jsonb_build_object('name', jsonb_build_object('from', v_a.name, 'to', v_b.name)),
    null, left(p_request_id, 100));
  return true;
end;
$$;

revoke all on function public.keep_list_value(uuid, text) from public, anon;
revoke all on function public.merge_list_value(uuid, uuid, text) from public, anon;
revoke all on function public.mark_list_values_distinct(uuid, uuid, text) from public, anon;
grant execute on function public.keep_list_value(uuid, text) to authenticated;
grant execute on function public.merge_list_value(uuid, uuid, text) to authenticated;
grant execute on function public.mark_list_values_distinct(uuid, uuid, text) to authenticated;


-- =======================================================================================
-- 6. Reads
-- =======================================================================================

-- What a reviewer sees for one list: values waiting for review (who added them, and the
-- campaigns that use them) and pairs of active values that may be duplicates.
create or replace function public.get_list_review(p_list_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.require_list_reviewer();
begin
  if not exists (select 1 from public.lists where key = p_list_key) then
    raise exception 'List not found' using errcode = 'no_data_found';
  end if;
  return jsonb_build_object(
    'mergeable', private.list_accepts_form_values(p_list_key),
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'name', i.name, 'added_by', p.display_name, 'added_at', i.created_at,
               'campaigns', u.codes, 'campaign_count', u.n)
             order by i.created_at desc)
        from public.list_items i
        left join public.profiles p on p.id = i.created_by
        cross join lateral (
          select count(*) as n,
                 coalesce(jsonb_agg(x.code order by x.code) filter (where x.rn <= 5), '[]') as codes
            from (select c.code, row_number() over (order by c.code) as rn
                    from public.campaigns c
                   where c.brand_id = i.id or c.campaign_type_id = i.id
                      or exists (select 1 from public.campaign_list_items l
                                  where l.campaign_id = c.id and l.item_id = i.id)) x) u
       where i.list_key = p_list_key and i.needs_review and i.status = 'active'), '[]'),
    'duplicates', coalesce((
      select jsonb_agg(jsonb_build_object(
               'a', jsonb_build_object('id', d.a_id, 'name', d.a_name),
               'b', jsonb_build_object('id', d.b_id, 'name', d.b_name),
               'reason', d.reason)
             order by lower(d.a_name), lower(d.b_name))
        from (select a.id as a_id, a.name as a_name, b.id as b_id, b.name as b_name,
                     private.list_value_likeness(private.list_value_key(a.name),
                                                 private.list_value_key(b.name)) as reason
                from public.list_items a
                join public.list_items b
                  on b.list_key = a.list_key and b.status = 'active' and a.id < b.id
               where a.list_key = p_list_key and a.status = 'active'
                 and not exists (select 1 from public.list_item_distinct_pairs x
                                  where x.list_key = a.list_key and x.item_a = a.id and x.item_b = b.id)) d
       where d.reason is not null), '[]'));
end;
$$;

revoke all on function public.get_list_review(text) from public, anon;
grant execute on function public.get_list_review(text) to authenticated;

-- Same signature as migration 19; reviewers may read it too.
create or replace function public.list_lists()
returns table (
  key           text,
  name          text,
  description   text,
  active_count  bigint,
  retired_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null
     or not (private.user_has_permission(v_actor, 'settings.view')
             or private.user_has_permission(v_actor, 'lists.review')) then
    raise exception 'Not allowed: settings.view is required' using errcode = 'insufficient_privilege';
  end if;
  return query
  select l.key, l.name, l.description,
         count(i.id) filter (where i.status = 'active'),
         count(i.id) filter (where i.status = 'retired')
  from public.lists l
  left join public.list_items i on i.list_key = l.key
  group by l.key, l.name, l.description, l.sort_order
  order by l.sort_order, l.name;
end;
$$;

-- Same arguments as migration 28, plus each value's other names (so typing "fb" finds
-- Facebook) and whether it waits for review.
drop function public.list_campaign_options();

create function public.list_campaign_options()
returns table (list_key text, id uuid, name text, code text, aliases text[], needs_review boolean)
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
  select i.list_key, i.id, i.name, i.code,
         coalesce((select array_agg(a.alias order by lower(a.alias))
                     from public.list_item_aliases a where a.item_id = i.id), '{}'),
         i.needs_review
  from public.list_items i
  where i.status = 'active'
    and i.list_key in ('brands', 'campaign_types', 'currencies', 'channels', 'industries', 'regions',
                       'expense_categories')
  order by i.list_key, lower(i.name), i.id;
end;
$$;

revoke all on function public.list_campaign_options() from public, anon;
grant execute on function public.list_campaign_options() to authenticated;


-- =======================================================================================
-- 7. Change History: readable details for the new list events
--    (same signature as migrations 17, 19, 21, 23, 27, 28 and 29)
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
      || case when p_changes ? 'needs_review' then ', added from a form, needs review' else '' end
    when p_action = 'list_item.updated' then
      concat_ws('; ',
        case when p_changes ? 'name' then
          (p_changes #>> '{name,from}') || ' → ' || (p_changes #>> '{name,to}') end,
        case when p_changes ? 'code' then
          'code ' || coalesce(p_changes #>> '{code,from}', 'none') || ' → '
                  || coalesce(p_changes #>> '{code,to}', 'none') end)
    when p_action in ('list_item.retired', 'list_item.restored', 'list_item.kept') then
      p_changes #>> '{name,to}'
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
