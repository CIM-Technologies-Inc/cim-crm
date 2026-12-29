-- Migration 34: Campaigns, tracking links (tracker M2-8; product owner's go-ahead 2026-12-29).
--
-- Sources: the proposal (M2: a tracking link builder that adds UTM tags identifying the
-- campaign, one link per advertisement, social media post or email; M3: an inquiry that
-- arrives through the link is tied to the campaign and channel) and the Marketing
-- requirements (every lead has a source; the missing source rate is a KPI).
--
--   * campaign_links: a campaign's tracking links. Each has a label, one of the campaign's
--     channels, a medium from the new Link mediums list, a destination (https://), an
--     optional keyword, and the finished address. Links are retired and restored, never
--     deleted: leads will point to them (Form Studio and Leads read the tags later).
--   * The tags are made here, so reports group the same way every time:
--       utm_source   the channel's code, or its name, in lower case with dashes
--       utm_medium   the medium's code, or its name, the same way
--       utm_campaign the campaign code (cmp-2026-001); it does not change on a rename
--       utm_content  made from the label, so two ads on one channel can be told apart
--       utm_term     the optional keyword (Google Ads), percent-encoded
--     The tags are kept as they were made: a link already published does not change when a
--     channel or medium is renamed later. One campaign can't have two links with the same
--     source, medium and content (retired links included: restore instead).
--   * The destination keeps its own parameters and its #part; old utm_ tags are replaced.
--   * Who: everyone who can see the campaign sees its links (no budget data). Creating,
--     retiring and restoring: the same people as channel results (campaigns.update, or
--     campaigns.create on a campaign one owns or created). No new permissions.
--   * When: draft, pending approval and approved, so links are ready on launch day. A closed
--     or cancelled campaign's links don't change.
--   * Link mediums: a new list kept by the Marketing Director (a marketing list, like
--     migration 33's Reasons), starting with the usual values and their codes.
--   * Change History: campaign.link_created, campaign.link_retired, campaign.link_restored
--     name the channel and the label (Campaigns filter).
--   * Links don't change the campaign's version (updated_at), like costs and results.
--   * Short links that count clicks, QR codes and allowed destination domains wait (product
--     owner 2026-12-29): they need a public redirect page, a company short domain and a
--     privacy check.


-- =======================================================================================
-- 1. The Link mediums list (a marketing list)
-- =======================================================================================
insert into public.lists (key, name, description, sort_order) values
  ('link_mediums', 'Link mediums',
   'The kind of traffic a tracking link brings (utm_medium). The code is the tag; without '
   'one, the name is used in lower case.', 9)
on conflict (key) do nothing;

-- Added only where the list does not have the name or code yet (case ignored). No
-- change-history entries: reference data, like migrations 22, 26 and 28.
insert into public.list_items (list_key, name, code)
select 'link_mediums', v.name, v.code
from (values
  ('Social (unpaid posts)', 'social'),
  ('Paid social',           'paid_social'),
  ('Paid search',           'cpc'),
  ('Email',                 'email'),
  ('Display ads',           'display'),
  ('Referral',              'referral'),
  ('QR code',               'qr')
) as v (name, code)
where not exists (select 1 from public.list_items i
                   where i.list_key = 'link_mediums'
                     and (lower(i.name) = lower(v.name) or lower(i.code) = lower(v.code)));

create or replace function private.list_is_marketing(p_list_key text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_list_key in ('brands', 'campaign_types', 'channels', 'industries',
                                 'link_mediums', 'reasons', 'regions'),
                  false);
$$;

revoke all on function private.list_is_marketing(text) from public, anon, authenticated;

-- The keys are written out: clients cannot call private functions inside a policy.
drop policy "lists: read marketing lists with lists.update_marketing" on public.lists;
drop policy "list_items: read marketing lists with lists.update_marketing" on public.list_items;

create policy "lists: read marketing lists with lists.update_marketing"
  on public.lists for select to authenticated
  using (key in ('brands', 'campaign_types', 'channels', 'industries', 'link_mediums', 'reasons',
                 'regions')
         and (select public.has_permission('lists.update_marketing')));

create policy "list_items: read marketing lists with lists.update_marketing"
  on public.list_items for select to authenticated
  using (list_key in ('brands', 'campaign_types', 'channels', 'industries', 'link_mediums',
                      'reasons', 'regions')
         and (select public.has_permission('lists.update_marketing')));

update public.permissions
   set description = 'Add, rename, retire and restore values in Brands, Campaign types, '
                     || 'Channels, Industries, Link mediums, Reasons and Regions.'
 where key = 'lists.update_marketing';

-- Same signature as migration 32, with Link mediums for the Create link dialog.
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
                       'expense_categories', 'link_mediums')
  order by i.list_key, lower(i.name), i.id;
end;
$$;

revoke all on function public.list_campaign_options() from public, anon;
grant execute on function public.list_campaign_options() to authenticated;


-- =======================================================================================
-- 2. The table
-- =======================================================================================
create table public.campaign_links (
  id            uuid        primary key default gen_random_uuid(),
  campaign_id   uuid        not null references public.campaigns (id) on delete restrict,
  label         text        not null,
  channel_list  text        not null default 'channels',
  channel_id    uuid        not null,
  medium_list   text        not null default 'link_mediums',
  medium_id     uuid        not null,
  destination   text        not null,
  utm_source    text        not null,
  utm_medium    text        not null,
  utm_campaign  text        not null,
  utm_content   text        not null,
  utm_term      text,
  url           text        not null,
  status        text        not null default 'active',
  created_at    timestamptz not null default now(),
  created_by    uuid        not null references public.profiles (id),
  retired_at    timestamptz,
  retired_by    uuid        references public.profiles (id),

  constraint campaign_links_channel_list check (channel_list = 'channels'),
  constraint campaign_links_channel_fk foreign key (channel_list, channel_id)
    references public.list_items (list_key, id),
  constraint campaign_links_medium_list check (medium_list = 'link_mediums'),
  constraint campaign_links_medium_fk foreign key (medium_list, medium_id)
    references public.list_items (list_key, id),
  constraint campaign_links_label_check check (label = btrim(label) and char_length(label) between 1 and 100),
  constraint campaign_links_destination_check check (
    char_length(destination) <= 2000 and destination ~ '^https://'),
  constraint campaign_links_tags_check check (
    utm_source ~ '^[a-z0-9_]+(-[a-z0-9_]+)*$' and utm_medium ~ '^[a-z0-9_]+(-[a-z0-9_]+)*$'
    and utm_campaign ~ '^[a-z0-9_]+(-[a-z0-9_]+)*$' and utm_content ~ '^[a-z0-9_]+(-[a-z0-9_]+)*$'),
  constraint campaign_links_term_check check (
    utm_term is null or (utm_term = btrim(utm_term) and char_length(utm_term) between 1 and 100)),
  constraint campaign_links_status_check check (status in ('active', 'retired')),
  constraint campaign_links_retired_check check (
    (status = 'retired') = (retired_at is not null) and (retired_at is null) = (retired_by is null)),
  constraint campaign_links_one_per_tags unique (campaign_id, utm_source, utm_medium, utm_content)
);

create index campaign_links_channel_idx on public.campaign_links (channel_list, channel_id);
create index campaign_links_medium_idx on public.campaign_links (medium_list, medium_id);

comment on table public.campaign_links is
  'A campaign''s tracking links (migration 34): the destination with UTM tags. Retired, never '
  'deleted. Read and written only through the campaign functions.';
comment on column public.campaign_links.url is
  'The finished address to put in the ad, post or email.';
comment on column public.campaign_links.utm_content is
  'Made from the label when the link was created.';

alter table public.campaign_links enable row level security;
revoke all on table public.campaign_links from anon, authenticated, service_role;


-- =======================================================================================
-- 3. Helpers (not callable by clients)
-- =======================================================================================

-- A tag value: lower case, anything but letters, digits and _ becomes one dash, at most 100
-- characters, no dash at either end. Empty when nothing is left.
create or replace function private.utm_slug(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(left(btrim(regexp_replace(lower(coalesce(p_text, '')), '[^a-z0-9_]+', '-', 'g'), '-'), 100), '-');
$$;

-- Percent-encodes text for an address (RFC 3986 unreserved characters stay as they are).
create or replace function private.url_encode(p_text text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_bytes bytea := convert_to(coalesce(p_text, ''), 'UTF8');
  v_out   text := '';
  v_byte  integer;
begin
  for i in 0 .. length(v_bytes) - 1 loop
    v_byte := get_byte(v_bytes, i);
    if v_byte between 48 and 57 or v_byte between 65 and 90 or v_byte between 97 and 122
       or v_byte in (45, 46, 95, 126) then
      v_out := v_out || chr(v_byte);
    else
      v_out := v_out || '%' || upper(lpad(to_hex(v_byte), 2, '0'));
    end if;
  end loop;
  return v_out;
end;
$$;

-- The destination with the tags: its own parameters kept (utm_ ones dropped), the tags after
-- them, and its #part at the end.
create or replace function private.campaign_link_url(p_destination text, p_tags text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_hash  integer := position('#' in p_destination);
  v_frag  text := case when v_hash > 0 then substr(p_destination, v_hash) else '' end;
  v_rest  text := case when v_hash > 0 then left(p_destination, v_hash - 1) else p_destination end;
  v_q     integer := position('?' in v_rest);
  v_base  text := case when v_q > 0 then left(v_rest, v_q - 1) else v_rest end;
  v_query text := case when v_q > 0 then substr(v_rest, v_q + 1) else '' end;
  v_kept  text;
begin
  select string_agg(p, '&' order by n) into v_kept
    from unnest(string_to_array(v_query, '&')) with ordinality as t (p, n)
   where p <> '' and lower(split_part(p, '=', 1)) !~ '^utm_';
  return v_base || '?' || concat_ws('&', v_kept, p_tags) || v_frag;
end;
$$;

-- A link and its campaign, locked, for retiring and restoring.
create or replace function private.campaign_link_for_change(p_actor uuid, p_link_id uuid)
returns public.campaign_links
language plpgsql
set search_path = ''
as $$
declare
  v public.campaign_links;
  c public.campaigns;
begin
  select * into v from public.campaign_links where id = p_link_id;
  if not found then
    raise exception 'Link not found' using errcode = 'no_data_found';
  end if;
  c := private.campaign_for_change(p_actor, v.campaign_id);
  if not private.campaign_can_record_results(p_actor, c) then
    raise exception 'Not allowed to change this campaign''s links' using errcode = 'insufficient_privilege';
  end if;
  if c.status not in ('draft', 'pending_approval', 'approved') then
    raise exception 'Links can''t change once a campaign is closed or cancelled'
      using errcode = 'invalid_parameter_value';
  end if;
  select * into v from public.campaign_links where id = p_link_id for update;
  return v;
end;
$$;

revoke all on function private.utm_slug(text) from public, anon, authenticated;
revoke all on function private.url_encode(text) from public, anon, authenticated;
revoke all on function private.campaign_link_url(text, text) from public, anon, authenticated;
revoke all on function private.campaign_link_for_change(uuid, uuid) from public, anon, authenticated;


-- =======================================================================================
-- 4. Creating, retiring and restoring links
-- =======================================================================================

-- p_fields: label, channel_id, medium_id, destination, term (optional). Returns the id.
create or replace function public.create_campaign_link(
  p_campaign_id uuid, p_fields jsonb, p_request_id text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor   uuid := (select auth.uid());
  c         public.campaigns;
  v_label   text;
  v_dest    text;
  v_term    text;
  v_channel public.list_items;
  v_medium  public.list_items;
  v_source  text;
  v_med     text;
  v_camp    text;
  v_content text;
  v_tags    text;
  v_other   public.campaign_links;
  v_id      uuid;
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  c := private.campaign_for_change(v_actor, p_campaign_id);
  if not private.campaign_can_record_results(v_actor, c) then
    raise exception 'Not allowed to create links on this campaign' using errcode = 'insufficient_privilege';
  end if;
  if c.status not in ('draft', 'pending_approval', 'approved') then
    raise exception 'Links can''t be created once a campaign is closed or cancelled'
      using errcode = 'invalid_parameter_value';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'Invalid link' using errcode = 'invalid_parameter_value';
  end if;

  v_label := private.campaign_text(p_fields, 'label', 100);
  if v_label is null then
    raise exception 'Enter a label' using errcode = 'invalid_parameter_value';
  end if;
  v_content := private.utm_slug(v_label);
  if v_content = '' then
    raise exception 'Use letters or numbers in the label' using errcode = 'invalid_parameter_value';
  end if;

  select i.* into v_channel from public.list_items i
   where i.id = private.campaign_uuid(p_fields -> 'channel_id', 'channel_id');
  if v_channel.id is null then
    raise exception 'Choose a channel' using errcode = 'invalid_parameter_value';
  end if;
  if not exists (select 1 from public.campaign_list_items l
                  where l.campaign_id = c.id and l.list_key = 'channels' and l.item_id = v_channel.id) then
    raise exception 'Choose one of the campaign''s channels' using errcode = 'invalid_parameter_value';
  end if;

  select i.* into v_medium from public.list_items i
   where i.id = private.campaign_uuid(p_fields -> 'medium_id', 'medium_id')
     and i.list_key = 'link_mediums' and i.status = 'active';
  if v_medium.id is null then
    raise exception 'Choose a medium from the list' using errcode = 'invalid_parameter_value';
  end if;

  v_dest := private.campaign_text(p_fields, 'destination', 2000);
  if v_dest is null then
    raise exception 'Enter the destination address' using errcode = 'invalid_parameter_value';
  end if;
  if v_dest !~* '^https://[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:[0-9]{1,5})?([/?#]|$)'
     or v_dest ~ '\s' then
    raise exception 'The destination must be a web address starting with https://, with no spaces'
      using errcode = 'invalid_parameter_value';
  end if;
  v_term := private.campaign_text(p_fields, 'term', 100);

  v_source := private.utm_slug(coalesce(v_channel.code, v_channel.name));
  v_med    := private.utm_slug(coalesce(v_medium.code, v_medium.name));
  v_camp   := private.utm_slug(c.code);

  select * into v_other from public.campaign_links
   where campaign_id = c.id and utm_source = v_source and utm_medium = v_med and utm_content = v_content;
  if v_other.id is not null then
    raise exception '%', case when v_other.status = 'retired'
      then 'A retired link has this channel, medium and label. Restore it instead'
      else 'This campaign already has a link with this channel, medium and label' end
      using errcode = 'unique_violation';
  end if;

  v_tags := concat_ws('&',
    'utm_source=' || v_source, 'utm_medium=' || v_med, 'utm_campaign=' || v_camp,
    'utm_content=' || v_content,
    case when v_term is not null then 'utm_term=' || private.url_encode(v_term) end);

  insert into public.campaign_links
    (campaign_id, label, channel_id, medium_id, destination, utm_source, utm_medium, utm_campaign,
     utm_content, utm_term, url, created_by)
  values (c.id, v_label, v_channel.id, v_medium.id, v_dest, v_source, v_med, v_camp, v_content,
          v_term, private.campaign_link_url(v_dest, v_tags), v_actor)
  returning id into v_id;

  perform private.write_audit('user', v_actor, 'campaign.link_created', 'campaign', c.id,
    'Link created: ' || c.code || ' ' || c.name,
    jsonb_build_object(
      'label', jsonb_build_object('from', null, 'to', v_label),
      'channel', jsonb_build_object('from', null, 'to', v_channel.name),
      'medium', jsonb_build_object('from', null, 'to', v_medium.name)),
    jsonb_build_object('link_id', v_id), left(p_request_id, 100));
  return v_id;
end;
$$;

revoke all on function public.create_campaign_link(uuid, jsonb, text) from public, anon;
grant execute on function public.create_campaign_link(uuid, jsonb, text) to authenticated;

-- Retires (p_retired true) or restores a link. Returns false when it already was.
create or replace function public.set_campaign_link_retired(
  p_link_id uuid, p_retired boolean, p_request_id text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v       public.campaign_links;
  c       public.campaigns;
begin
  if v_actor is null or not public.current_user_can_act() then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;
  if p_retired is null then
    raise exception 'Invalid value for retired' using errcode = 'invalid_parameter_value';
  end if;
  v := private.campaign_link_for_change(v_actor, p_link_id);
  if (v.status = 'retired') = p_retired then
    return false;
  end if;

  update public.campaign_links
     set status = case when p_retired then 'retired' else 'active' end,
         retired_at = case when p_retired then now() end,
         retired_by = case when p_retired then v_actor end
   where id = v.id;

  select * into c from public.campaigns where id = v.campaign_id;
  perform private.write_audit('user', v_actor,
    case when p_retired then 'campaign.link_retired' else 'campaign.link_restored' end,
    'campaign', c.id,
    case when p_retired then 'Link retired: ' else 'Link restored: ' end || c.code || ' ' || c.name,
    jsonb_build_object(
      'label', jsonb_build_object('from', null, 'to', v.label),
      'channel', jsonb_build_object('from', null,
                                    'to', (select i.name from public.list_items i where i.id = v.channel_id))),
    jsonb_build_object('link_id', v.id), left(p_request_id, 100));
  return true;
end;
$$;

revoke all on function public.set_campaign_link_retired(uuid, boolean, text) from public, anon;
grant execute on function public.set_campaign_link_retired(uuid, boolean, text) to authenticated;


-- =======================================================================================
-- 5. The campaign page: links and can.manage_links
--    (same signature as migration 29, plus 'links' and can.manage_links)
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
      'change_owner', private.user_has_permission(v_actor, 'campaigns.update'))
  );
end;
$$;


-- =======================================================================================
-- 6. Change History wording (same signature as migration 32, plus campaign.link_*)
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
