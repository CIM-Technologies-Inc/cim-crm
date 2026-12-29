-- Migration 33: Reasons joins the marketing lists; the two list permissions say which lists.
--
-- Product owner's decision 2026-12-29: two list permissions stay (each list has an owner).
--   * Reasons (why a lead is lost, for Leads later) is Marketing and Sales vocabulary, so the
--     Marketing Director keeps it with Brands, Campaign types, Channels, Industries and Regions.
--     Currencies and Expense categories stay with the Administrator (lists.update): they feed
--     budgets and spend.
--   * changed     private.list_is_marketing, the two marketing-list read policies, and the
--                 descriptions of lists.update and lists.update_marketing.
-- list_lists, require_list_editor and the list item functions use list_is_marketing, so they
-- follow without change. No grants change.


-- The marketing lists, now with Reasons.
create or replace function private.list_is_marketing(p_list_key text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_list_key in ('brands', 'campaign_types', 'channels', 'industries', 'reasons',
                                 'regions'),
                  false);
$$;

revoke all on function private.list_is_marketing(text) from public, anon, authenticated;

-- The keys are written out: clients cannot call private functions inside a policy.
drop policy "lists: read marketing lists with lists.update_marketing" on public.lists;
drop policy "list_items: read marketing lists with lists.update_marketing" on public.list_items;

create policy "lists: read marketing lists with lists.update_marketing"
  on public.lists for select to authenticated
  using (key in ('brands', 'campaign_types', 'channels', 'industries', 'reasons', 'regions')
         and (select public.has_permission('lists.update_marketing')));

create policy "list_items: read marketing lists with lists.update_marketing"
  on public.list_items for select to authenticated
  using (list_key in ('brands', 'campaign_types', 'channels', 'industries', 'reasons', 'regions')
         and (select public.has_permission('lists.update_marketing')));

-- Say which lists each permission covers (shown under the permission on the role editor).
update public.permissions
   set description = 'Add, rename, retire and restore items in every list, including Currencies '
                     || 'and Expense categories.'
 where key = 'lists.update';

update public.permissions
   set description = 'Add, rename, retire and restore values in Brands, Campaign types, '
                     || 'Channels, Industries, Reasons and Regions.'
 where key = 'lists.update_marketing';
