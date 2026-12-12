-- Story Builder Console: client logins (which emails can log in, and which client each one sees).
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project).
-- Logins your clients already have are added to the list, so they keep working. Safe to run again.

begin;

-- 1. The list. Each email belongs to one client. A client can have several emails.
do $$
declare
  clients_t text;
begin
  select format_type(atttypid, atttypmod) into clients_t
    from pg_attribute where attrelid = 'public.clients'::regclass and attname = 'id';
  execute format(
    'create table if not exists public.client_logins (
       id uuid primary key default gen_random_uuid(),
       email text not null unique check (email = lower(btrim(email)) and length(email) <= 254 and email ~ ''^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$''),
       client_id %s not null references public.clients(id) on delete cascade,
       user_id uuid unique references auth.users(id) on delete set null,
       created_at timestamptz not null default now(),
       last_sent_at timestamptz
     )', clients_t);
end $$;
create index if not exists client_logins_client_idx on public.client_logins (client_id);

-- Only the server can read or change the list. Admins see it through the function in step 4.
alter table public.client_logins enable row level security;
revoke all on public.client_logins from anon, authenticated;
grant all on public.client_logins to service_role;

-- 2. Add the client logins that already exist.
insert into public.client_logins (email, client_id, user_id)
  select lower(btrim(u.email)), p.client_id, p.id
  from public.profiles p join auth.users u on u.id = p.id
  where p.role::text = 'client' and p.client_id is not null and coalesce(btrim(u.email), '') <> ''
on conflict do nothing;

-- 3. Keep logins and the list in step, whoever makes the change.
-- A client profile can only be linked to the client its email is listed under.
create or replace function public.console_client_profile_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.role::text is distinct from 'client' or new.client_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.id = old.id and new.client_id is not distinct from old.client_id
    and new.role::text is not distinct from old.role::text then
    return new;
  end if;
  if not exists (
    select 1 from public.client_logins l
    where l.client_id = new.client_id
      and (l.user_id = new.id or l.email = (select lower(btrim(u.email)) from auth.users u where u.id = new.id))
  ) then
    raise exception 'Add this email to Client logins in the console first.';
  end if;
  return new;
end $$;
drop trigger if exists profiles_client_guard on public.profiles;
create trigger profiles_client_guard before insert or update on public.profiles
  for each row execute function public.console_client_profile_guard();

-- Moving an email changes which client the person sees. Removing it takes away their access straight away.
-- This never changes admins, managers or employees.
create or replace function public.console_client_login_sync()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := coalesce(old.user_id, (select u.id from auth.users u where lower(btrim(u.email)) = old.email limit 1));
begin
  if tg_op = 'DELETE' then
    delete from public.profiles p where p.id = v_user and p.role::text = 'client';
    return old;
  end if;
  if new.email <> old.email then
    raise exception 'A login email can''t be changed. Remove it and add the new one.';
  end if;
  if new.client_id is distinct from old.client_id then
    update public.profiles p set client_id = new.client_id where p.id = v_user and p.role::text = 'client';
  end if;
  return new;
end $$;
drop trigger if exists client_logins_sync on public.client_logins;
create trigger client_logins_sync after update or delete on public.client_logins
  for each row execute function public.console_client_login_sync();

-- 4. The list for the Client logins page. Admins only.
create or replace function public.console_client_logins()
returns table (id uuid, email text, client_id text, created_at timestamptz, last_sent_at timestamptz, last_login timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles p where p.id = auth.uid() and p.role::text = 'admin') then
    raise exception 'Only admins can see client logins.' using errcode = '42501';
  end if;
  return query
    select l.id, l.email, l.client_id::text, l.created_at, l.last_sent_at, u.last_sign_in_at::timestamptz
    from public.client_logins l left join auth.users u on u.id = l.user_id
    order by l.email;
end $$;

revoke all on function public.console_client_profile_guard(), public.console_client_login_sync(),
  public.console_client_logins() from public, anon, authenticated;
grant execute on function public.console_client_logins() to authenticated;

commit;

-- 5. Make the changes available to the app straight away.
notify pgrst, 'reload schema';

-- 6. Check the result. Rows 1 to 4 should say OK.
--    Rows 5 to 7 show who can see client data, and anything that runs when an account is created.
--    Send these rows to be checked: in the results, choose Export, then Copy as Markdown.
select * from (
  select 1 as n, 'login list is private' as item,
    case when relrowsecurity and not has_table_privilege('authenticated', oid, 'select')
      and not has_table_privilege('anon', oid, 'select') then 'OK' else 'PROBLEM' end as result
  from pg_class where oid = 'public.client_logins'::regclass
  union all
  select 2, 'login protection is on', case when count(*) = 2 then 'OK' else 'PROBLEM' end
  from pg_trigger where tgname in ('profiles_client_guard', 'client_logins_sync') and tgenabled = 'O'
  union all
  select 3, 'every client login is on the list',
    case when count(*) = 0 then 'OK' else 'PROBLEM: ' || count(*) || ' missing' end
  from public.profiles p
  where p.role::text = 'client' and p.client_id is not null
    and not exists (select 1 from public.client_logins l where l.user_id = p.id and l.client_id = p.client_id)
  union all
  select 4, 'client data is protected', case when count(*) = 5 and bool_and(relrowsecurity) then 'OK' else 'PROBLEM' end
  from pg_class where relnamespace = 'public'::regnamespace
    and relname in ('clients', 'content_items', 'invoices', 'activity_log', 'profiles')
  union all
  select 5, 'rule: ' || tablename || ' / ' || policyname || ' (' || cmd || ', ' || array_to_string(roles, ',') || ', ' || permissive || ')',
    'using: ' || coalesce(qual, '-') || ' | check: ' || coalesce(with_check, '-')
  from pg_policies where schemaname = 'public'
    and tablename in ('clients', 'content_items', 'invoices', 'activity_log', 'profiles', 'people', 'leads')
  union all
  select 6, 'runs on new accounts: ' || t.tgname, pg_get_functiondef(t.tgfoid)
  from pg_trigger t where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal
  union all
  select 7, 'helper used by a rule: ' || p.proname, pg_get_functiondef(p.oid)
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.proname not like 'console\_%'
    and exists (select 1 from pg_policies r where r.schemaname = 'public'
      and r.tablename in ('clients', 'content_items', 'invoices', 'activity_log', 'profiles', 'people', 'leads')
      and position(p.proname || '(' in coalesce(r.qual, '') || coalesce(r.with_check, '')) > 0)
) checks
order by n, item;

 