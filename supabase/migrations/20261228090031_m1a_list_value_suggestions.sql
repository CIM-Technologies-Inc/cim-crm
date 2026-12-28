-- Migration 31: values from forms become suggestions (product owner, 2026-12-28, following
-- the usual practice for lists used in reports, and Marketing's rule that Specialists,
-- Associates and Interns "could not access any settings").
--
--   * List owners (lists.review or lists.update: Administrator, Marketing Director,
--     Marketing Manager) who type a new value on a form add it to the list for everyone, as
--     on Settings & Lists. No review needed.
--   * Everyone else who may add values (campaigns.create or campaigns.update) suggests it:
--     the value is saved with needs_review = true and can be used on their campaign at once.
--     On the form it is offered only to the person who suggested it and to list owners, until
--     a list owner approves it (keep_list_value) or maps it to an existing value
--     (merge_list_value). The shared list therefore changes only with an owner's approval.
--   * list_campaign_options returns which suggestions are the caller's own (`mine`), so the
--     form can offer them; others' suggestions still come back, marked, so a campaign that
--     already uses one shows it with its name. Suggestions are not secret, only not offered.
--   * The campaign page tells the Director when a campaign waiting for approval uses a
--     suggested value (worked out by the page from the options).
--   * Change History: a suggestion reads "…, suggested from a form"; approving it is
--     list_item.kept ("Suggested value approved").


-- =======================================================================================
-- 1. Adding from a form: owners add, others suggest
--    (same signature as migration 30)
-- =======================================================================================
create or replace function public.add_list_value(
  p_list_key text, p_name text, p_force boolean default false, p_request_id text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := (select auth.uid());
  v_list   public.lists;
  v_name   text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_item   public.list_items;
  v_into   public.list_items;
  v_match  jsonb;
  v_id     uuid;
  v_owner  boolean;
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
  v_owner := private.user_has_permission(v_actor, 'lists.review')
          or private.user_has_permission(v_actor, 'lists.update');

  -- The same name, capitals ignored, retired values included. Someone else's suggestion
  -- with that name is used too, so two people's suggestions become one.
  select * into v_item from public.list_items where list_key = p_list_key and lower(name) = lower(v_name);
  if found then
    if v_item.status = 'active' then
      return jsonb_build_object('result', 'exists', 'id', v_item.id, 'name', v_item.name,
                                'suggested', v_item.needs_review);
    end if;
    if v_item.merged_into is not null then
      select * into v_into from public.list_items where id = v_item.merged_into;
      if v_into.status = 'active' then
        return jsonb_build_object('result', 'other_name', 'id', v_into.id, 'name', v_into.name,
                                  'suggested', v_into.needs_review);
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
    return jsonb_build_object('result', 'other_name', 'id', v_item.id, 'name', v_item.name,
                              'suggested', v_item.needs_review);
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
  values (p_list_key, v_name, not v_owner, v_actor, v_actor)
  returning id into v_id;

  perform private.write_audit(
    'user', v_actor, 'list_item.created', 'list_item', v_id,
    case when v_owner then 'List item added to ' || v_list.name || ' from a form'
         else 'List item suggested for ' || v_list.name || ' from a form' end,
    jsonb_build_object('name', jsonb_build_object('from', null, 'to', v_name))
      || case when v_owner then '{}'::jsonb
              else jsonb_build_object('needs_review', jsonb_build_object('from', null, 'to', true)) end,
    null, left(p_request_id, 100));
  return jsonb_build_object('result', case when v_owner then 'added' else 'suggested' end,
                            'id', v_id, 'name', v_name, 'suggested', not v_owner);
end;
$$;


-- =======================================================================================
-- 2. The form's choices: which suggestions are the caller's own
-- =======================================================================================
drop function public.list_campaign_options();

-- Same arguments as migration 30, plus `mine`: a suggestion (needs_review) the caller made.
create function public.list_campaign_options()
returns table (list_key text, id uuid, name text, code text, aliases text[], needs_review boolean,
               mine boolean)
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
         i.needs_review,
         i.needs_review and i.created_by = v_actor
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
-- 3. Change History wording (same signature as migration 30)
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
