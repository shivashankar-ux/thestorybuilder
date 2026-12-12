-- Story Builder Console: month-by-month client dashboard.
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project), after console-client-access.sql.
-- It adds 3 columns and 1 function. It only fills in the new month column, and it is safe to run again.

begin;
 
-- 1. How many reels a month each client gets. Empty means automatic: 4 for Video content, none for other services.
--    reel_plan keeps the numbers for earlier months, so renewing or changing a plan doesn't change them.
alter table public.clients add column if not exists reels_per_month int
  check (reels_per_month between 0 and 60);
alter table public.clients add column if not exists reel_plan jsonb not null default '{}'::jsonb
  check (jsonb_typeof(reel_plan) = 'object');

-- 2. The month each content item belongs to, such as 2026-12. It stays the same until your team changes it.
alter table public.content_items add column if not exists month text
  check (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

-- Existing items use their production date, or the date they were added or sent, or today.
-- If a plan starts after the 15th, its first month is the next one. Items made earlier in that plan move with it.
with dated as (
  select i.id, i.client_id, (coalesce(to_jsonb(i) ->> 'shoot_date', to_jsonb(i) ->> 'created_at', to_jsonb(i) ->> 'sent_at', now()::text)::timestamptz
    at time zone 'Asia/Kolkata')::date as day
  from public.content_items i where i.month is null
), placed as (
  select d.id, case
    when c.months > 0 and extract(day from s.start_day) > 15 and d.day >= s.start_day
      and date_trunc('month', d.day) = date_trunc('month', s.start_day)
    then d.day + interval '1 month' - make_interval(days => extract(day from d.day)::int - 1)
    else d.day end as day
  from dated d
  left join public.clients c on c.id = d.client_id
  left join lateral (select left(to_jsonb(c) ->> 'start_date', 10)::date as start_day) s on true
)
update public.content_items i set month = to_char(p.day, 'YYYY-MM') from placed p where p.id = i.id and i.month is null;

-- Anything added without a month goes into the current month in India.
alter table public.content_items alter column month set default to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM');
alter table public.content_items alter column month set not null;

-- 3. The client's own dashboard, now with months. It still has no notes, fees or team details.
create or replace function public.console_client_dashboard()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'client', (
      select jsonb_build_object('id', c.id, 'name', c.name, 'contact', c.contact, 'service', c.service, 'months', c.months,
        'start_date', c.start_date, 'end_date', c.end_date, 'end_custom', c.end_custom, 'status', c.status, 'created_at', c.created_at,
        'reels_per_month', c.reels_per_month, 'reel_plan', c.reel_plan)
      from public.clients c where c.id::text = public.console_doc_client()),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'client_id', i.client_id, 'title', i.title, 'type', i.type, 'stage', i.stage,
        'rev', i.rev, 'sent_at', i.sent_at, 'shoot_date', i.shoot_date, 'views', i.views, 'likes', i.likes, 'saves', i.saves,
        'note', i.note, 'month', i.month) order by i.id)
      from public.content_items i where i.client_id::text = public.console_doc_client()), '[]'::jsonb))
$$;
revoke all on function public.console_client_dashboard() from public, anon, authenticated;
grant execute on function public.console_client_dashboard() to authenticated;

commit;

-- 4. Make the changes available to the app straight away.
notify pgrst, 'reload schema';

-- 5. Check the result. Rows 1 to 4 should say OK. Row 5 shows how many items are in each month.
select * from (
  select 1 as n, 'monthly numbers are ready' as item, case when count(*) = 2 then 'OK' else 'CHECK' end as result
  from information_schema.columns
  where table_schema = 'public' and table_name = 'clients' and column_name in ('reels_per_month', 'reel_plan')
  union all
  select 2, 'every item has a month', case when count(*) = 0 then 'OK' else 'CHECK: ' || count(*) || ' missing' end
  from public.content_items where month is null
  union all
  select 3, 'only logged-in users can open the dashboard',
    case when has_function_privilege('authenticated', 'public.console_client_dashboard()', 'execute')
      and not has_function_privilege('anon', 'public.console_client_dashboard()', 'execute') then 'OK' else 'CHECK' end
  union all
  select 4, 'clients still can''t use the tables directly', case when count(*) = 2 then 'OK' else 'CHECK: run console-client-access.sql' end
  from pg_policies where schemaname = 'public' and policyname = 'Console staff only' and permissive = 'RESTRICTIVE'
    and tablename in ('clients', 'content_items')
  union all
  select 5, 'items in each month', coalesce(string_agg(m.month || ': ' || m.total, ', ' order by m.month), 'No items yet')
  from (select month, count(*) as total from public.content_items group by month) m
) checks
order by n;
