-- Migration 24: the choices for the campaign form (Campaigns screens, M2 Step 2).
--
-- The editable lists can be read only with settings.view (migration 19), which campaign
-- users do not have. This function gives anyone who can see or create campaigns the active
-- items of the six lists a campaign uses, and nothing else: no retired items, no other lists.
-- The campaign itself carries the names of the items it already uses (get_campaign), so a
-- campaign that still points at a retired item shows it without this function.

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
    and i.list_key in ('brands', 'campaign_types', 'currencies', 'channels', 'industries', 'regions')
  order by i.list_key, lower(i.name), i.id;
end;
$$;

revoke all on function public.list_campaign_options() from public, anon;
grant execute on function public.list_campaign_options() to authenticated;
