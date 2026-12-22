-- What each team member may read or change through Claude (the connector) and Kittu, part by part.
-- The admin sets it in the console (your name → Connect Claude → Permissions). Admins always have everything.
-- Only the console's server reads and writes this table. Run once in "story-builder-console". Safe to run again.

begin;

create table if not exists public.console_ai_permissions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  perms jsonb not null default '{}',
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.console_ai_permissions enable row level security;
revoke all on public.console_ai_permissions from public, anon, authenticated;

commit;

select 'the admin decides what each person can use' as item,
  case when exists (select 1 from pg_class where relname = 'console_ai_permissions' and relrowsecurity) then 'OK' else 'CHECK' end as result;
