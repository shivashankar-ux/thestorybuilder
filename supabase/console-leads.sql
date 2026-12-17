-- Story Builder Console: Leads (sales follow-ups), so no lead is ever forgotten.
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project), after console-documents.sql.
-- It only adds two new tables and one function. The old "leads" table (the shoot Pipeline) is not touched.
-- It is safe to run again.
--   * Admins see, edit, assign and delete every lead.
--   * Managers and team members see and update only the leads assigned to them.
--   * An active lead always has a next follow-up. Only Won and Lost leads don't.
--   * Every call, message, meeting, note and status change is kept forever on the lead's timeline.

begin;

-- 1. Leads.
create table if not exists public.console_leads (
  id uuid primary key default gen_random_uuid(),
  name text check (name is null or length(name) <= 120),
  business_name text check (business_name is null or length(business_name) <= 160),
  phone text not null check (phone ~ '^[0-9]{8,15}$'),
  source text not null default 'Other'
    check (source in ('WhatsApp', 'Call', 'Instagram', 'Facebook', 'Website', 'Referral', 'Other')),
  requirement text check (requirement is null or length(requirement) <= 2000),
  expected_value numeric check (expected_value is null or (expected_value >= 0 and expected_value < 1000000000)),
  priority text not null default 'Warm' check (priority in ('Hot', 'Warm', 'Cold')),
  status text not null default 'New'
    check (status in ('New', 'Contacted', 'Interested', 'Proposal Sent', 'Negotiation', 'Won', 'Lost')),
  assigned_to uuid default auth.uid() references auth.users (id) on delete set null,
  next_follow_up_at timestamptz,
  follow_up_reason text check (follow_up_reason is null or length(follow_up_reason) <= 300),
  last_contacted_at timestamptz,
  last_note text check (last_note is null or length(last_note) <= 2000),
  lost_reason text check (lost_reason is null or length(lost_reason) <= 300),
  client_id text check (client_id is null or length(client_id) <= 64),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint console_leads_named check (length(btrim(coalesce(name, ''))) > 0 or length(btrim(coalesce(business_name, ''))) > 0),
  -- The core rule: an active lead always has its next follow-up.
  constraint console_leads_follow_up check (status in ('Won', 'Lost') or next_follow_up_at is not null),
  constraint console_leads_lost_reason check (status <> 'Lost' or length(btrim(coalesce(lost_reason, ''))) > 0)
);
create index if not exists console_leads_follow_idx on public.console_leads (next_follow_up_at) where status not in ('Won', 'Lost');
create index if not exists console_leads_assigned_idx on public.console_leads (assigned_to);
create index if not exists console_leads_phone_idx on public.console_leads (phone);

create or replace function public.console_leads_touch()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists console_leads_touch on public.console_leads;
create trigger console_leads_touch before update on public.console_leads
  for each row execute function public.console_leads_touch();

-- 2. The timeline. Entries are never changed; they go only when an admin deletes the lead.
create table if not exists public.console_lead_activity (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.console_leads (id) on delete cascade,
  type text not null check (type in ('Call', 'WhatsApp', 'Meeting', 'Note', 'Status Change')),
  outcome text check (outcome is null or outcome in ('Answered', 'No Answer', 'Busy', 'Call Back Later', 'Interested', 'Not Interested')),
  what_they_said text check (what_they_said is null or length(what_they_said) <= 2000),
  next_follow_up_at timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_by_name text check (created_by_name is null or length(created_by_name) <= 120),
  created_at timestamptz not null default now(),
  constraint console_lead_activity_answered check (outcome is distinct from 'Answered' or length(btrim(coalesce(what_they_said, ''))) > 0)
);
create index if not exists console_lead_activity_lead_idx on public.console_lead_activity (lead_id, created_at desc);

-- 3. Who can do what.
alter table public.console_leads enable row level security;
alter table public.console_lead_activity enable row level security;
revoke all on public.console_leads, public.console_lead_activity from anon, authenticated;
grant select, insert, update, delete on public.console_leads to authenticated;
grant select, insert, delete on public.console_lead_activity to authenticated;

drop policy if exists "Leads: admins all, others their own" on public.console_leads;
create policy "Leads: admins all, others their own" on public.console_leads for select to authenticated
  using ((select public.console_doc_role()) = 'admin'
    or ((select public.console_doc_role()) in ('manager', 'employee') and (assigned_to = (select auth.uid()) or created_by = (select auth.uid()))));

drop policy if exists "Leads: add" on public.console_leads;
create policy "Leads: add" on public.console_leads for insert to authenticated
  with check ((select public.console_doc_role()) = 'admin'
    or ((select public.console_doc_role()) in ('manager', 'employee') and assigned_to = (select auth.uid())));

drop policy if exists "Leads: update" on public.console_leads;
create policy "Leads: update" on public.console_leads for update to authenticated
  using ((select public.console_doc_role()) = 'admin'
    or ((select public.console_doc_role()) in ('manager', 'employee') and assigned_to = (select auth.uid())))
  with check ((select public.console_doc_role()) = 'admin'
    or ((select public.console_doc_role()) in ('manager', 'employee') and assigned_to = (select auth.uid())));

drop policy if exists "Leads: only admins delete" on public.console_leads;
create policy "Leads: only admins delete" on public.console_leads for delete to authenticated
  using ((select public.console_doc_role()) = 'admin');

drop policy if exists "Lead timeline: see" on public.console_lead_activity;
create policy "Lead timeline: see" on public.console_lead_activity for select to authenticated
  using (exists (select 1 from public.console_leads l where l.id = lead_id));

drop policy if exists "Lead timeline: add" on public.console_lead_activity;
create policy "Lead timeline: add" on public.console_lead_activity for insert to authenticated
  with check (created_by = (select auth.uid()) and exists (select 1 from public.console_leads l where l.id = lead_id
    and ((select public.console_doc_role()) = 'admin' or l.assigned_to = (select auth.uid()))));

drop policy if exists "Lead timeline: only admins delete" on public.console_lead_activity;
create policy "Lead timeline: only admins delete" on public.console_lead_activity for delete to authenticated
  using ((select public.console_doc_role()) = 'admin');

-- 4. "Is this phone number already a lead or a client?" Works across everyone's leads,
--    but only says where, never whose or what.
create or replace function public.console_lead_phone_taken(p_phone text, p_except uuid default null)
returns text language sql stable security definer set search_path = ''
as $$
  select case
    when (select public.console_doc_role()) not in ('admin', 'manager', 'employee') then null
    when exists (select 1 from public.console_leads l where l.phone = p_phone and (p_except is null or l.id <> p_except)) then 'lead'
    when exists (select 1 from public.clients c
      where right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 10) = right(p_phone, 10) and length(p_phone) >= 10) then 'client'
  end
$$;
revoke all on function public.console_lead_phone_taken(text, uuid) from public, anon;
grant execute on function public.console_lead_phone_taken(text, uuid) to authenticated;

-- Optional location and business type. Also in console-leads-details.sql, for databases set up before they were added.
alter table public.console_leads add column if not exists location text check (location is null or length(location) <= 160);
alter table public.console_leads add column if not exists business_type text check (business_type is null or length(business_type) <= 80);

commit;

-- 5. Make the changes available to the app straight away.
notify pgrst, 'reload schema';

-- 6. Check the result. Every row should say OK.
select * from (
  select 1 as n, 'leads and their timeline are ready' as item,
    case when count(*) = 2 then 'OK' else 'CHECK' end as result
  from information_schema.tables where table_schema = 'public' and table_name in ('console_leads', 'console_lead_activity')
  union all
  select 2, 'only logged-in staff can use them', case when count(*) = 2 then 'OK' else 'CHECK' end
  from pg_class where relname in ('console_leads', 'console_lead_activity') and relrowsecurity
  union all
  select 3, 'an active lead must have a next follow-up',
    case when exists (select 1 from pg_constraint where conname = 'console_leads_follow_up') then 'OK' else 'CHECK' end
) checks
order by n;
