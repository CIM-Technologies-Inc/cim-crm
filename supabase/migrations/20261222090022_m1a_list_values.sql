-- Migration 22: the list values from the Marketing requirements document of 2026-12-21
-- (tracker M1-8; docs/decisions/open-decisions.md, OD-45 and OD-32).
--
--   * Brands      all 19 "Products and Services" in the document (product owner's decision
--                 2026-12-22: all 19, not only the "12 CIM brands" the planning section names);
--   * Channels    the document's 20 lead sources (one list serves campaigns and leads);
--   * Industries  the five target industries;
--   * Regions     a new, seventh list: the six target regions for planning.
-- Obvious spelling slips in the document are corrected (for example "Simens" → Siemens,
-- "Tiktok" → TikTok). Codes are left empty: the document gives none.
-- Reasons, Campaign types and Currencies are not in the document and are left as they are.
--
-- Items are added only where the list has no item with that name (case ignored, retired
-- items included), so running this again changes nothing and never brings back an item that
-- was retired on screen. Like migrations 19 and 20, it writes no change-history entries: this
-- file is the record of where the values came from. Later changes on screen are recorded.

insert into public.lists (key, name, sort_order) values
  ('regions', 'Regions', 7)
on conflict (key) do nothing;

update public.lists l
set description = v.description
from (values
  ('brands',     'Products and services CIM sells. Starting values from the Marketing requirements (2026-12-21).'),
  ('channels',   'Where a campaign runs and where a lead came from. Starting values from the Marketing requirements (2026-12-21).'),
  ('industries', 'Target industries. Starting values from the Marketing requirements (2026-12-21).'),
  ('regions',    'Target regions for planning. Starting values from the Marketing requirements (2026-12-21).')
) as v (key, description)
where l.key = v.key and l.description is null;

insert into public.list_items (list_key, name)
select v.list_key, v.name
from (values
  ('brands', 'Autodesk X-Industry'),
  ('brands', 'Autodesk D&M'),
  ('brands', 'Siemens'),
  ('brands', 'Formlabs'),
  ('brands', 'Zuken'),
  ('brands', 'SketchUp'),
  ('brands', 'HP Plotter'),
  ('brands', 'HP Workstations'),
  ('brands', 'Other HP Products'),
  ('brands', 'Sophos'),
  ('brands', 'Microsoft'),
  ('brands', 'Dell'),
  ('brands', 'HP Plotter Service'),
  ('brands', 'Other IT Services'),
  ('brands', 'Alteon 3D'),
  ('brands', 'Access Plus'),
  ('brands', 'CIM Merch'),
  ('brands', 'CEC'),
  ('brands', 'Professional Services'),

  ('channels', 'Website'),
  ('channels', 'Facebook (Generic)'),
  ('channels', 'Facebook Paid Ads'),
  ('channels', 'Google Ads'),
  ('channels', 'LinkedIn'),
  ('channels', 'Meta (Facebook and Instagram)'),
  ('channels', 'Webinar'),
  ('channels', 'Email Marketing'),
  ('channels', 'Seminar or Workshop'),
  ('channels', 'Forum'),
  ('channels', 'Executive Event'),
  ('channels', 'Round Table Event'),
  ('channels', 'Client Visit'),
  ('channels', 'Walk-in'),
  ('channels', 'Phone Call'),
  ('channels', 'Referral'),
  ('channels', 'Viber Inquiry'),
  ('channels', 'WhatsApp'),
  ('channels', 'Text Inquiry'),
  ('channels', 'TikTok'),

  ('industries', 'AEC'),
  ('industries', 'Manufacturing'),
  ('industries', 'Education'),
  ('industries', 'IT'),
  ('industries', 'Government'),

  ('regions', 'NCR'),
  ('regions', 'North Luzon'),
  ('regions', 'South Luzon'),
  ('regions', 'Visayas'),
  ('regions', 'Mindanao'),
  ('regions', 'International')
) as v (list_key, name)
where not exists (
  select 1 from public.list_items i
  where i.list_key = v.list_key and lower(i.name) = lower(v.name)
);
