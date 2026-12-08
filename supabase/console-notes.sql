-- Story Builder Console: private notes for admins and managers, reasons for pending shoots,
-- and Telegram for logins (so Kittu can send each person reminders from their own notes).
-- Run in the SQL editor of the CONSOLE Supabase project (not the store project), after console-telegram-2.sql.
-- It only adds things. Nothing is changed or deleted, and it is safe to run again.

begin;

-- 1. Notes. Each person sees and changes only their own notes. Nobody else can, not even an admin.
create table if not exists public.console_notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null default (now() at time zone 'Asia/Kolkata')::date,
  text text not null default '' check (length(text) <= 5000),
  checks jsonb not null default '[]'::jsonb check (jsonb_typeof(checks) = 'array' and jsonb_array_length(checks) <= 50),
  color text not null default 'yellow' check (color in ('yellow', 'pink', 'blue', 'green', 'purple', 'white')),
  image_path text check (image_path is null or (length(image_path) <= 200 and split_part(image_path, '/', 1) = owner_id::text)),
  image_kind text check (image_kind is null or image_kind in ('photo', 'drawing')),
  client_id text check (client_id is null or length(client_id) <= 64),
  remind_at timestamptz,
  reminded_at timestamptz,
  source text not null default 'console' check (source in ('console', 'telegram', 'voice')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists console_notes_owner_day_idx on public.console_notes (owner_id, day);
create index if not exists console_notes_remind_idx on public.console_notes (remind_at) where remind_at is not null and reminded_at is null;

create or replace function public.console_notes_touch()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists console_notes_touch on public.console_notes;
create trigger console_notes_touch before update on public.console_notes
  for each row execute function public.console_notes_touch();

alter table public.console_notes enable row level security;
revoke all on public.console_notes from anon, authenticated;
grant select, delete on public.console_notes to authenticated;
-- The owner is always the person who is logged in, so it can't be set to someone else.
grant insert (id, day, text, checks, color, image_path, image_kind, client_id, remind_at) on public.console_notes to authenticated;
grant update (day, text, checks, color, image_path, image_kind, client_id, remind_at, reminded_at) on public.console_notes to authenticated;

drop policy if exists "Notes are private to their owner" on public.console_notes;
create policy "Notes are private to their owner" on public.console_notes
  for all to authenticated
  using (owner_id = (select auth.uid()) and (select public.console_doc_role()) in ('admin', 'manager'))
  with check (owner_id = (select auth.uid()) and (select public.console_doc_role()) in ('admin', 'manager'));

-- 2. Photos and drawings for notes, in a private bucket. Each person's files are in a folder named after them.
do $$
begin
  if exists (select 1 from storage.buckets where id = 'console-notes' and public) then
    raise exception 'A PUBLIC bucket named "console-notes" already exists. Nothing was changed.';
  end if;
end $$;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('console-notes', 'console-notes', false, 5242880, array['image/webp', 'image/jpeg', 'image/png'])
  on conflict (id) do nothing;

drop policy if exists "Notes files are private to their owner" on storage.objects;
create policy "Notes files are private to their owner" on storage.objects
  for all to authenticated
  using (bucket_id = 'console-notes' and split_part(name, '/', 1) = (select auth.uid())::text
    and (select public.console_doc_role()) in ('admin', 'manager'))
  with check (bucket_id = 'console-notes' and split_part(name, '/', 1) = (select auth.uid())::text
    and (select public.console_doc_role()) in ('admin', 'manager'));
-- A restrictive rule, so a broader storage rule can't open this bucket to anyone else: only the owner, and only admins and managers.
-- Other buckets are not affected.
drop policy if exists "Notes bucket owner only" on storage.objects;
create policy "Notes bucket owner only" on storage.objects
  as restrictive for all to public
  using (bucket_id is distinct from 'console-notes' or coalesce(split_part(name, '/', 1) = (select auth.uid())::text
    and (select public.console_doc_role()) in ('admin', 'manager'), false))
  with check (bucket_id is distinct from 'console-notes' or coalesce(split_part(name, '/', 1) = (select auth.uid())::text
    and (select public.console_doc_role()) in ('admin', 'manager'), false));

-- 3. Telegram for logins: where Kittu sends each person their reminders. Only the server can read or change it.
create table if not exists public.console_login_telegram (
  user_id uuid primary key references auth.users (id) on delete cascade,
  chat_id text check (length(chat_id) <= 40),
  code text unique check (code ~ '^[a-f0-9]{24}$'),
  code_at timestamptz
);
alter table public.console_login_telegram enable row level security;
revoke all on public.console_login_telegram from anon, authenticated;

-- 4. Why a month's shoot is pending, such as {"2026-12": "Client is travelling"}. Kittu puts it in the summaries.
alter table public.clients add column if not exists visit_reasons jsonb not null default '{}'::jsonb
  check (jsonb_typeof(visit_reasons) = 'object');

commit;

-- Make the new tables available to the app straight away.
notify pgrst, 'reload schema';

-- Check the result. All four rows should say OK.
select * from (
  select 1 as n, 'notes are private' as item,
    case when (select relrowsecurity from pg_class where oid = 'public.console_notes'::regclass)
      and exists (select 1 from pg_policies where tablename = 'console_notes') then 'OK' else 'PROBLEM' end as result
  union all
  select 2, 'notes photos bucket is private',
    case when exists (select 1 from storage.buckets where id = 'console-notes' and not public) then 'OK' else 'PROBLEM' end
  union all
  select 3, 'telegram for logins is server only',
    case when (select relrowsecurity from pg_class where oid = 'public.console_login_telegram'::regclass) then 'OK' else 'PROBLEM' end
  union all
  select 4, 'pending reasons are ready',
    case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'clients' and column_name = 'visit_reasons') then 'OK' else 'CHECK' end
) checks
order by n;
