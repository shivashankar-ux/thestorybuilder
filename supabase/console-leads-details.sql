-- Leads: an optional location (area or city) and business type (Gym, Cafe, Interior...) for each lead.
-- Run once in the console project's Supabase SQL editor ("story-builder-console"). Safe to run again.

alter table public.console_leads add column if not exists location text
  check (location is null or length(location) <= 160);
alter table public.console_leads add column if not exists business_type text
  check (business_type is null or length(business_type) <= 80);

notify pgrst, 'reload schema';

select case when count(*) = 2 then 'OK: leads have a location and a business type' else 'CHECK' end as result
from information_schema.columns
where table_schema = 'public' and table_name = 'console_leads' and column_name in ('location', 'business_type');
