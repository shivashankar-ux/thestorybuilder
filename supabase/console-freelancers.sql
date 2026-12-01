-- Story Builder Console: freelancers and what you pay them.
-- Run once in the SQL editor of the CONSOLE Supabase project (not the store project).
-- It only adds two tables. Existing data is not changed, and it is safe to run again.
-- It does not depend on console-crm-upgrade.sql.

begin;

-- 1. Tables. Link columns copy the type of the id they point to.
do $$
declare
  clients_t text;
  items_t   text;
begin
  select format_type(atttypid, atttypmod) into clients_t
    from pg_attribute where attrelid = 'public.clients'::regclass and attname = 'id';
  select format_type(atttypid, atttypmod) into items_t
    from pg_attribute where attrelid = 'public.content_items'::regclass and attname = 'id';

  create table if not exists public.freelancers (
    id uuid primary key default gen_random_uuid(),
    name text not null,
    profession text not null,
    phone text,
    notes text,
    created_at timestamptz not null default now()
  );

  -- Deleting a client or a video keeps the expense, so your spending totals stay right.
  execute format(
    'create table if not exists public.freelancer_expenses (
       id uuid primary key default gen_random_uuid(),
       freelancer_id uuid not null references public.freelancers(id) on delete cascade,
       type text not null,
       amount numeric(12,2) not null check (amount > 0),
       expense_date date not null,
       client_id %s references public.clients(id) on delete set null,
       item_id %s references public.content_items(id) on delete set null,
       note text,
       paid boolean not null default false,
       paid_on date,
       created_at timestamptz not null default now()
     )', clients_t, items_t);
end $$;

create index if not exists freelancer_expenses_freelancer_idx
  on public.freelancer_expenses (freelancer_id);

-- 2. Only admins can see or change these tables. Managers, employees and clients cannot.
alter table public.freelancers enable row level security;
alter table public.freelancer_expenses enable row level security;
revoke all on public.freelancers, public.freelancer_expenses from anon;
grant select, insert, update, delete on public.freelancers, public.freelancer_expenses to authenticated;

drop policy if exists "Console admins manage freelancers" on public.freelancers;
create policy "Console admins manage freelancers" on public.freelancers
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'admin'));

drop policy if exists "Console admins manage freelancer expenses" on public.freelancer_expenses;
create policy "Console admins manage freelancer expenses" on public.freelancer_expenses
  for all to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'admin'))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'admin'));

commit;

-- 3. Make the new tables available to the app straight away.
notify pgrst, 'reload schema';

-- 4. Check the result: both rows should say true.
select relname as table_name, relrowsecurity as protected
from pg_class
where oid in ('public.freelancers'::regclass, 'public.freelancer_expenses'::regclass);
