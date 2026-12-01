-- Story Builder Console: documents, phase D1 (tables, access rules and private storage).
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project).
-- It only adds things. Existing data is not changed, and it is safe to run again.
-- Next, run docs-reference/console-documents-seed.sql. That file has the template text,
-- so it stays on your computer: this repo is public.

begin;

-- 1. Who is asking? These only ever return the caller's own role and client.
create or replace function public.console_doc_role()
returns text language sql stable security definer set search_path = ''
as $$ select p.role::text from public.profiles p where p.id = auth.uid() $$;

create or replace function public.console_doc_client()
returns text language sql stable security definer set search_path = ''
as $$ select p.client_id::text from public.profiles p where p.id = auth.uid() and p.role::text = 'client' $$;

revoke all on function public.console_doc_role(), public.console_doc_client() from public;
grant execute on function public.console_doc_role(), public.console_doc_client() to anon, authenticated;

-- 2. Tables.
create table if not exists public.document_templates (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9][a-z0-9_-]{0,59}$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  category text not null check (length(btrim(category)) between 1 and 80),
  description text not null default '' check (length(description) <= 500),
  field_groups text[] not null default '{}',
  html text not null check (length(html) between 1 and 200000),
  is_system boolean not null default false,
  updated_at timestamptz not null default now()
);

-- client_id copies the type of clients.id. Deleting a client also deletes their documents.
do $$
declare
  clients_t text;
begin
  select format_type(atttypid, atttypmod) into clients_t
    from pg_attribute where attrelid = 'public.clients'::regclass and attname = 'id';

  execute format(
    'create table if not exists public.generated_documents (
       id uuid primary key default gen_random_uuid(),
       template_key text not null,
       client_id %s references public.clients(id) on delete cascade,
       title text not null check (length(btrim(title)) between 1 and 200),
       data jsonb not null default ''{}'' check (jsonb_typeof(data) = ''object''),
       html text not null check (length(html) <= 500000),
       status text not null default ''draft'' check (status in (''draft'', ''sent'', ''signed'')),
       shared_with_client boolean not null default false,
       sent_via text check (length(sent_via) <= 40),
       sent_at timestamptz,
       created_by uuid default auth.uid() references auth.users(id) on delete set null,
       created_at timestamptz not null default now(),
       check (not shared_with_client or client_id is not null)
     )', clients_t);
end $$;

create index if not exists generated_documents_client_idx on public.generated_documents (client_id);
create index if not exists generated_documents_created_idx on public.generated_documents (created_at desc);

-- Only one row is allowed. Empty values print as a blank line in documents.
create table if not exists public.agency_profile (
  id smallint primary key default 1 check (id = 1),
  name text not null check (length(btrim(name)) between 1 and 200),
  address text,
  phone text,
  email text,
  gst text,
  representative text,
  payment_details text,
  fee_monthly numeric(12,2) check (fee_monthly >= 0),
  fee_quarterly numeric(12,2) check (fee_quarterly >= 0),
  fee_half_yearly numeric(12,2) check (fee_half_yearly >= 0),
  fee_annual numeric(12,2) check (fee_annual >= 0),
  reschedule_fee numeric(12,2) check (reschedule_fee >= 0),
  extra_revision_fee numeric(12,2) check (extra_revision_fee >= 0)
);
insert into public.agency_profile (id, name) values (1, 'The Story Builder') on conflict (id) do nothing;

create table if not exists public.document_files (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 200),
  category text not null check (length(btrim(category)) between 1 and 80),
  note text not null default '',
  storage_path text not null unique check (length(storage_path) between 1 and 500)
);

create or replace function public.console_doc_touch()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;

drop trigger if exists document_templates_touch on public.document_templates;
create trigger document_templates_touch before update on public.document_templates
  for each row execute function public.console_doc_touch();

-- 3. Access rules. Start from no access, then give each role only what it needs.
alter table public.document_templates enable row level security;
alter table public.generated_documents enable row level security;
alter table public.agency_profile enable row level security;
alter table public.document_files enable row level security;

revoke all on public.document_templates, public.generated_documents, public.agency_profile, public.document_files
  from anon, authenticated;

grant select on public.document_templates, public.generated_documents, public.agency_profile, public.document_files
  to authenticated;

-- Templates, files and agency details: admins and managers can read, and only admins can change them.
-- Nobody can mark a template as built in, or delete a built-in one, from the app.
grant insert (id, key, name, category, description, field_groups, html) on public.document_templates to authenticated;
grant update (name, category, description, field_groups, html) on public.document_templates to authenticated;
grant delete on public.document_templates to authenticated;

drop policy if exists "Documents staff read templates" on public.document_templates;
create policy "Documents staff read templates" on public.document_templates
  for select to authenticated using ((select public.console_doc_role()) in ('admin', 'manager'));
drop policy if exists "Documents admins add templates" on public.document_templates;
create policy "Documents admins add templates" on public.document_templates
  for insert to authenticated with check ((select public.console_doc_role()) = 'admin' and not is_system);
drop policy if exists "Documents admins edit templates" on public.document_templates;
create policy "Documents admins edit templates" on public.document_templates
  for update to authenticated
  using ((select public.console_doc_role()) = 'admin') with check ((select public.console_doc_role()) = 'admin');
drop policy if exists "Documents admins delete custom templates" on public.document_templates;
create policy "Documents admins delete custom templates" on public.document_templates
  for delete to authenticated using ((select public.console_doc_role()) = 'admin' and not is_system);

grant update (name, address, phone, email, gst, representative, payment_details, fee_monthly, fee_quarterly,
  fee_half_yearly, fee_annual, reschedule_fee, extra_revision_fee) on public.agency_profile to authenticated;

drop policy if exists "Documents staff read agency" on public.agency_profile;
create policy "Documents staff read agency" on public.agency_profile
  for select to authenticated using ((select public.console_doc_role()) in ('admin', 'manager'));
drop policy if exists "Documents admins edit agency" on public.agency_profile;
create policy "Documents admins edit agency" on public.agency_profile
  for update to authenticated
  using ((select public.console_doc_role()) = 'admin') with check ((select public.console_doc_role()) = 'admin');

drop policy if exists "Documents staff read files" on public.document_files;
create policy "Documents staff read files" on public.document_files
  for select to authenticated using ((select public.console_doc_role()) in ('admin', 'manager'));

-- Saved documents: admins and managers have full access. Who made a document, and when, can't be changed.
-- Clients can only read documents shared with them.
grant insert (id, template_key, client_id, title, data, html, status, shared_with_client, sent_via, sent_at)
  on public.generated_documents to authenticated;
grant update (client_id, title, data, html, status, shared_with_client, sent_via, sent_at)
  on public.generated_documents to authenticated;
grant delete on public.generated_documents to authenticated;

drop policy if exists "Documents staff manage documents" on public.generated_documents;
create policy "Documents staff manage documents" on public.generated_documents
  for all to authenticated
  using ((select public.console_doc_role()) in ('admin', 'manager'))
  with check ((select public.console_doc_role()) in ('admin', 'manager'));
drop policy if exists "Documents clients read shared" on public.generated_documents;
create policy "Documents clients read shared" on public.generated_documents
  for select to authenticated
  using (shared_with_client and client_id::text = (select public.console_doc_client()));

-- 4. Private storage. Stop, and change nothing, if a public bucket already uses this name.
do $$
begin
  if exists (select 1 from storage.buckets where id = 'documents' and public) then
    raise exception 'A PUBLIC bucket named "documents" already exists. Nothing was changed.';
  end if;
end $$;
insert into storage.buckets (id, name, public, file_size_limit)
  values ('documents', 'documents', false, 10485760) on conflict (id) do nothing;

-- Admins and managers can read the files, which is needed to make signed links.
-- For now, upload files in the Supabase dashboard.
drop policy if exists "Documents staff read storage" on storage.objects;
create policy "Documents staff read storage" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and (select public.console_doc_role()) in ('admin', 'manager'));

-- A restrictive rule, so a broader storage rule can't open this bucket to anyone else.
-- Other buckets are not affected.
drop policy if exists "Documents bucket staff only" on storage.objects;
create policy "Documents bucket staff only" on storage.objects
  as restrictive for all to public
  using (bucket_id is distinct from 'documents' or coalesce((select public.console_doc_role()) in ('admin', 'manager'), false))
  with check (bucket_id is distinct from 'documents' or coalesce((select public.console_doc_role()) in ('admin', 'manager'), false));

commit;

-- 5. Make the new tables available to the app straight away.
notify pgrst, 'reload schema';

-- 6. Check the result. Rows 1 to 4 should all say OK.
--    The "profiles rule" rows show who can change logins. Send a screenshot of them: if people can
--    change their own role, they can get around every rule above.
select * from (
  select 1 as n, 'four tables protected' as item,
    case when count(*) = 4 and bool_and(relrowsecurity) then 'OK' else 'PROBLEM' end as result
  from pg_class where oid in ('public.document_templates'::regclass, 'public.generated_documents'::regclass,
    'public.agency_profile'::regclass, 'public.document_files'::regclass)
  union all
  select 2, 'private documents bucket',
    case when exists (select 1 from storage.buckets where id = 'documents' and not public) then 'OK' else 'PROBLEM' end
  union all
  select 3, 'access rules (9 for tables, 2 for storage)',
    case when (select count(*) from pg_policies where schemaname = 'public' and policyname like 'Documents %') = 9
      and (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'Documents %') = 2
      then 'OK' else 'PROBLEM' end
  union all
  select 4, 'profiles table protected',
    case when relrowsecurity then 'OK' else 'PROBLEM' end
  from pg_class where oid = 'public.profiles'::regclass
  union all
  select 5, 'profiles rule: ' || policyname || ' (' || cmd || ')',
    'using: ' || coalesce(qual, '-') || ' | check: ' || coalesce(with_check, '-')
  from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd <> 'SELECT'
) checks
order by n, item;
