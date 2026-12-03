-- Story Builder Console: task notes and a Done list.
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project), after console-crm-upgrade.sql.
-- It only adds 3 columns. Existing tasks aren't changed, and it is safe to run again.

begin;

-- A note for each task, when it was finished, and who added it.
alter table public.tasks add column if not exists note text check (length(note) <= 2000);
alter table public.tasks add column if not exists done_at timestamptz;
alter table public.tasks add column if not exists added_by text check (length(added_by) <= 120);

-- Finished tasks are listed newest first.
create index if not exists tasks_done_at_idx on public.tasks (done_at desc) where done;

commit;

-- Make the new fields available to the app straight away.
notify pgrst, 'reload schema';

-- Check the result. Both rows should say OK.
select * from (
  select 1 as n, 'task notes are ready' as item,
    case when count(*) = 3 then 'OK' else 'CHECK: run console-crm-upgrade.sql first' end as result
  from information_schema.columns
  where table_schema = 'public' and table_name = 'tasks' and column_name in ('note', 'done_at', 'added_by')
  union all
  select 2, 'only admins and managers can see tasks',
    case when c.relrowsecurity and not has_table_privilege('anon', c.oid, 'select') then 'OK' else 'CHECK' end
  from pg_class c where c.oid = 'public.tasks'::regclass
) checks
order by n;
