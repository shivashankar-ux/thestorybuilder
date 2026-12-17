-- Leads from Meta: Facebook and Instagram lead forms, and people who message the Page or Instagram (often from an ad).
-- Run once in the console project's Supabase SQL editor ("story-builder-console"). Safe to run again.
-- It also adds the optional location and business type.

begin;

alter table public.console_leads add column if not exists location text
  check (location is null or length(location) <= 160);
alter table public.console_leads add column if not exists business_type text
  check (business_type is null or length(business_type) <= 80);

-- Which kind of ad a lead came from (Sales, Hiring, or a [Category] in the form name), and the ad's names.
alter table public.console_leads add column if not exists category text check (category is null or length(category) <= 40);
alter table public.console_leads add column if not exists campaign text check (campaign is null or length(campaign) <= 160);
alter table public.console_leads add column if not exists form_name text check (form_name is null or length(form_name) <= 160);
alter table public.console_leads add column if not exists ad_name text check (ad_name is null or length(ad_name) <= 160);
create index if not exists console_leads_category_idx on public.console_leads (category, created_at desc);

-- Someone who messages on Messenger or Instagram may not have given a phone number yet.
-- Such a lead is known by their Messenger or Instagram id instead ("fb:123…" or "ig:123…").
alter table public.console_leads add column if not exists contact_ref text
  check (contact_ref is null or contact_ref ~ '^(fb|ig):[0-9]{1,40}$');
alter table public.console_leads alter column phone drop not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'console_leads_reachable') then
    alter table public.console_leads add constraint console_leads_reachable check (phone is not null or contact_ref is not null);
  end if;
end $$;
create unique index if not exists console_leads_contact_ref_idx on public.console_leads (contact_ref) where contact_ref is not null;

-- The Meta connection: the Page, its access key and the Google Sheet link. Only the server can read it.
create table if not exists public.console_meta (
  id int primary key default 1 check (id = 1),
  page_id text,
  page_name text,
  page_token text,
  ig_id text,
  ig_username text,
  sheet_webhook text,
  connected_at timestamptz,
  last_event_at timestamptz,
  last_error text
);
alter table public.console_meta enable row level security;
revoke all on public.console_meta from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';

select * from (
  select 1 as n, 'leads have location, business type, category and a Messenger/Instagram id' as item,
    case when count(*) = 4 then 'OK' else 'CHECK' end as result
  from information_schema.columns
  where table_schema = 'public' and table_name = 'console_leads' and column_name in ('location', 'business_type', 'contact_ref', 'category')
  union all
  select 2, 'a lead can come in without a phone number',
    case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'console_leads' and column_name = 'phone' and is_nullable = 'YES') then 'OK' else 'CHECK' end
  union all
  select 3, 'the Meta connection is stored privately',
    case when exists (select 1 from pg_class where relname = 'console_meta' and relrowsecurity) then 'OK' else 'CHECK' end
) checks
order by n;
