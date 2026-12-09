-- Story Builder Console: lets the server (Kittu, Telegram and the reminders) read and write the console's tables.
-- Run in the SQL editor of the CONSOLE Supabase project (story-builder-console), not the store project.
-- Why: on newer Supabase projects, tables made with SQL don't give the server's account (service_role) access
-- by themselves. Without this, Kittu can't read the team group setting, the notes or the Telegram links, and goes quiet.
-- service_role is only used on the server, with the secret key in Vercel. Nothing changes for logged-in users or visitors.
-- It only adds access. It is safe to run again.

-- Stops here, changing nothing, if this is the store project by mistake.
do $$
begin
  if to_regclass('public.people') is null or to_regclass('public.content_items') is null then
    raise exception 'WRONG PROJECT. This is not the console. At the top of Supabase, switch to the project "story-builder-console" and run this again there.';
  end if;
end $$;

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
-- Tables made later get the same access.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- "Admin" as a job on the Team page. The job list may be a type or a check, so both are handled.
do $$
declare col record; con record;
begin
  select data_type, udt_schema, udt_name into col from information_schema.columns
  where table_schema = 'public' and table_name = 'people' and column_name = 'job';
  if col.data_type = 'USER-DEFINED' then
    execute format('alter type %I.%I add value if not exists %L', col.udt_schema, col.udt_name, 'Admin');
  end if;
  for con in select conname, pg_get_constraintdef(oid) as def from pg_constraint
    where conrelid = 'public.people'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%job%' and pg_get_constraintdef(oid) not ilike '%''Admin''%'
  loop
    execute format('alter table public.people drop constraint %I', con.conname);
    execute format('alter table public.people add constraint %I %s', con.conname, replace(con.def, '''Manager''', '''Manager'', ''Admin'''));
  end loop;
end $$;

-- Freelancers get an area (like "Kompally"), and the place Kittu found for it, so "who is near Rampally?" is quick.
do $$
begin
  if to_regclass('public.freelancers') is not null then
    alter table public.freelancers add column if not exists area text;
    alter table public.freelancers add column if not exists lat double precision;
    alter table public.freelancers add column if not exists lng double precision;
    alter table public.freelancers add column if not exists located_area text;
  end if;
end $$;

-- Check the result. All rows should say OK.
select t as "table", case when has_table_privilege('service_role', 'public.' || t, 'select,insert,update,delete') then 'OK' else 'PROBLEM' end as result
from unnest(array['agency_profile', 'people', 'clients', 'content_items', 'activity_log', 'console_notes', 'console_login_telegram', 'profiles', 'freelancers']) as t
where to_regclass('public.' || t) is not null
order by 1;
