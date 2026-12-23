-- Migration 26: the campaign types (tracker M1-8; the list migration 22 left empty).
--
-- The twelve types are the product owner's list of 2026-12-23. As in migration 22, an item
-- is added only where the list has no item with that name (case ignored, retired items
-- included), so running this again changes nothing, never brings back a type that was
-- retired on screen, and leaves types already added on screen as they are. Codes are left
-- empty. Like migrations 19, 20 and 22, it writes no change-history entries: this file is the
-- record of where the values came from. Later changes on screen are recorded.

update public.lists
set description = 'Kinds of campaign. Starting values from the product owner (2026-12-23).'
where key = 'campaign_types' and description is null;

insert into public.list_items (list_key, name)
select 'campaign_types', v.name
from (values
  ('Webinar'),
  ('Seminar'),
  ('Workshop'),
  ('Forum'),
  ('Paid Ads'),
  ('Email Marketing'),
  ('Product Launch'),
  ('Promotion'),
  ('Trade Show'),
  ('Telemarketing'),
  ('SEO'),
  ('Other')
) as v (name)
where not exists (
  select 1 from public.list_items i
  where i.list_key = 'campaign_types' and lower(i.name) = lower(v.name)
);
