-- Story Builder Console: Telegram messages for the team.
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project).
-- It only adds 3 columns to the team list. Nothing is changed or deleted, and it is safe to run again.

begin;

-- Each team member's Telegram chat, and the one-time code in their Connect link.
alter table public.people add column if not exists telegram_chat_id text check (length(telegram_chat_id) <= 40);
alter table public.people add column if not exists telegram_code text check (telegram_code ~ '^[a-f0-9]{24}$');
alter table public.people add column if not exists telegram_code_at timestamptz;
create unique index if not exists people_telegram_code_idx on public.people (telegram_code) where telegram_code is not null;

commit;

-- Make the new fields available to the app straight away.
notify pgrst, 'reload schema';

-- Check the result. Both rows should say OK.
select * from (
  select 1 as n, 'telegram fields are ready' as item,
    case when count(*) = 3 then 'OK' else 'CHECK' end as result
  from information_schema.columns
  where table_schema = 'public' and table_name = 'people' and column_name in ('telegram_chat_id', 'telegram_code', 'telegram_code_at')
  union all
  select 2, 'people who are not logged in can''t see the team',
    case when c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select') then 'OK' else 'CHECK' end
  from pg_class c where c.oid = 'public.people'::regclass
) checks
order by n;
