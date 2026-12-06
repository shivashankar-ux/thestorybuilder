-- Story Builder Console: the Telegram team group, and visit dates for reminders.
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project), after console-telegram.sql.
-- It only adds columns. Nothing is changed or deleted, and it is safe to run again.

begin;

-- The team group the bot posts in, and the one-time code in its Connect link.
alter table public.agency_profile add column if not exists telegram_group_id text check (length(telegram_group_id) <= 40);
alter table public.agency_profile add column if not exists telegram_group_title text check (length(telegram_group_title) <= 120);
alter table public.agency_profile add column if not exists telegram_group_code text check (telegram_group_code ~ '^[a-f0-9]{24}$');
alter table public.agency_profile add column if not exists telegram_group_code_at timestamptz;

-- The planned visit date for each month, such as {"2026-12": "2026-12-12"}.
alter table public.clients add column if not exists visit_dates jsonb not null default '{}'::jsonb
  check (jsonb_typeof(visit_dates) = 'object');

commit;

-- Make the new fields available to the app straight away.
notify pgrst, 'reload schema';

-- Check the result. Both rows should say OK.
select * from (
  select 1 as n, 'team group fields are ready' as item,
    case when count(*) = 4 then 'OK' else 'CHECK: run console-documents.sql first' end as result
  from information_schema.columns
  where table_schema = 'public' and table_name = 'agency_profile' and column_name like 'telegram_group_%'
  union all
  select 2, 'visit dates are ready', case when count(*) = 1 then 'OK' else 'CHECK' end
  from information_schema.columns
  where table_schema = 'public' and table_name = 'clients' and column_name = 'visit_dates'
) checks
order by n;
