-- Story Builder Console: lets the server (Kittu, Telegram and the reminders) read and write the console's tables.
-- Run in the SQL editor of the CONSOLE Supabase project (story-builder-console), not the store project.
-- Why: on newer Supabase projects, tables made with SQL don't give the server's account (service_role) access
-- by themselves. Without this, Kittu can't read the team group setting, the notes or the Telegram links, and goes quiet.
-- service_role is only used on the server, with the secret key in Vercel. Nothing changes for logged-in users or visitors.
-- It only adds access. It is safe to run again.

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
-- Tables made later get the same access.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Check the result. All rows should say OK.
select t as "table", case when has_table_privilege('service_role', 'public.' || t, 'select,insert,update,delete') then 'OK' else 'PROBLEM' end as result
from unnest(array['agency_profile', 'people', 'clients', 'content_items', 'activity_log', 'console_notes', 'console_login_telegram', 'profiles']) as t
where to_regclass('public.' || t) is not null
order by 1;
