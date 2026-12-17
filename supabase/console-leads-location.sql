-- Leads: an optional location (area or city) for each lead.
-- Run once in the console project's Supabase SQL editor ("story-builder-console"). Safe to run again.

alter table public.console_leads add column if not exists location text
  check (location is null or length(location) <= 160);

notify pgrst, 'reload schema';

select case when exists (select 1 from information_schema.columns
  where table_schema = 'public' and table_name = 'console_leads' and column_name = 'location')
  then 'OK: leads have a location' else 'CHECK' end as result;
