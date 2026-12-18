-- Leads for the team: each person's own name and WhatsApp number, Meta's raw lead on every new lead,
-- and managers read and change leads only through the server (which never gives them the names saved in the
-- console or the owner's numbers).
-- Run once in the console project's Supabase SQL editor ("story-builder-console"). Safe to run again.

begin;

-- The lead exactly as Meta sent it (form answers, campaign, ad set, ad, form, platform). Kept for every new lead from now on.
alter table public.console_leads add column if not exists meta_raw jsonb;

-- Each person's own settings. Only they can see or change their row; the server reads them to hide the owner's numbers.
create table if not exists public.console_user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name text check (display_name is null or length(btrim(display_name)) between 1 and 80),
  whatsapp_number text check (whatsapp_number is null or whatsapp_number ~ '^\+[1-9][0-9]{7,14}$'),
  personal_number text check (personal_number is null or personal_number ~ '^\+[1-9][0-9]{7,14}$'),
  wa_app text not null default 'auto' check (wa_app in ('auto', 'business', 'personal')),
  updated_at timestamptz not null default now()
);
alter table public.console_user_settings enable row level security;
revoke all on public.console_user_settings from public, anon;
grant select, insert, update on public.console_user_settings to authenticated;

drop policy if exists "My settings: see" on public.console_user_settings;
create policy "My settings: see" on public.console_user_settings for select to authenticated
  using (user_id = (select auth.uid()));
-- A personal number (kept hidden from managers) is only for admins.
drop policy if exists "My settings: add" on public.console_user_settings;
create policy "My settings: add" on public.console_user_settings for insert to authenticated
  with check (user_id = (select auth.uid()) and (personal_number is null or (select public.console_doc_role()) = 'admin'));
drop policy if exists "My settings: change" on public.console_user_settings;
create policy "My settings: change" on public.console_user_settings for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (personal_number is null or (select public.console_doc_role()) = 'admin'));

-- Leads: only admins use the table directly. Managers and employees go through the console's server.
drop policy if exists "Leads: admins all, others their own" on public.console_leads;
drop policy if exists "Leads: admins see" on public.console_leads;
create policy "Leads: admins see" on public.console_leads for select to authenticated
  using ((select public.console_doc_role()) = 'admin');
drop policy if exists "Leads: add" on public.console_leads;
create policy "Leads: add" on public.console_leads for insert to authenticated
  with check ((select public.console_doc_role()) = 'admin');
drop policy if exists "Leads: update" on public.console_leads;
create policy "Leads: update" on public.console_leads for update to authenticated
  using ((select public.console_doc_role()) = 'admin')
  with check ((select public.console_doc_role()) = 'admin');

-- The timeline follows the leads (only admins see them directly); only admins add to it directly.
drop policy if exists "Lead timeline: add" on public.console_lead_activity;
create policy "Lead timeline: add" on public.console_lead_activity for insert to authenticated
  with check (created_by = (select auth.uid()) and (select public.console_doc_role()) = 'admin'
    and exists (select 1 from public.console_leads l where l.id = lead_id));

commit;

notify pgrst, 'reload schema';

select * from (
  select 1 as n, 'leads keep what Meta sent' as item,
    case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'console_leads' and column_name = 'meta_raw') then 'OK' else 'CHECK' end as result
  union all
  select 2, 'each person has their own name and WhatsApp, private to them',
    case when exists (select 1 from pg_class where relname = 'console_user_settings' and relrowsecurity)
      and (select count(*) from pg_policies where tablename = 'console_user_settings') = 3 then 'OK' else 'CHECK' end
  union all
  select 3, 'managers no longer read leads directly',
    case when exists (select 1 from pg_policies where tablename = 'console_leads' and policyname = 'Leads: admins see')
      and not exists (select 1 from pg_policies where tablename = 'console_leads' and policyname = 'Leads: admins all, others their own') then 'OK' else 'CHECK' end
) checks
order by n;
