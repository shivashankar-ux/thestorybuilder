-- Story Builder Console: lead details, follow-ups and tasks.
-- Run once in the SQL editor of the CONSOLE Supabase project (not the store project).
-- It only adds columns and one table. Existing rows are not changed, and it is safe to run again.

begin;

-- 1. Extra lead fields and the tasks table.
--    Link columns copy the type of the id they point to.
do $$
declare
  people_t  text;
  clients_t text;
  leads_t   text;
begin
  select format_type(atttypid, atttypmod) into people_t
    from pg_attribute where attrelid = 'public.people'::regclass and attname = 'id';
  select format_type(atttypid, atttypmod) into clients_t
    from pg_attribute where attrelid = 'public.clients'::regclass and attname = 'id';
  select format_type(atttypid, atttypmod) into leads_t
    from pg_attribute where attrelid = 'public.leads'::regclass and attname = 'id';

  alter table public.leads add column if not exists phone text;
  alter table public.leads add column if not exists value numeric not null default 0;
  alter table public.leads add column if not exists next_follow_up date;
  execute format(
    'alter table public.leads add column if not exists owner_id %s references public.people(id) on delete set null',
    people_t);

  execute format(
    'create table if not exists public.tasks (
       id uuid primary key default gen_random_uuid(),
       title text not null,
       due_date date,
       done boolean not null default false,
       owner_id %s references public.people(id) on delete set null,
       client_id %s references public.clients(id) on delete cascade,
       lead_id %s references public.leads(id) on delete cascade,
       created_at timestamptz not null default now()
     )', people_t, clients_t, leads_t);
end $$;

-- 2. Only admins and managers can see or change tasks. Client logins get nothing.
alter table public.tasks enable row level security;
revoke all on public.tasks from anon;
grant select, insert, update, delete on public.tasks to authenticated;

drop policy if exists "Console staff manage tasks" on public.tasks;
create policy "Console staff manage tasks" on public.tasks
  for all to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role::text in ('admin', 'manager')))
  with check (exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role::text in ('admin', 'manager')));

commit;

-- 3. Make the new fields available to the app straight away.
notify pgrst, 'reload schema';

-- 4. Check the result: leads now hold phone numbers and deal values, so none of
--    these rules should let client logins read leads.
select policyname, cmd, roles, qual
from pg_policies
where schemaname = 'public' and tablename = 'leads';
