-- Kittu on Claude: its memory for each person, the recent chat (shared by the console and Telegram), and changes waiting for a Yes.
-- Only the console's server reads and writes these tables (row level security is on, with no policies for logins).
-- Run once in the console project's Supabase SQL editor ("story-builder-console"). Safe to run again.

begin;

create table if not exists public.console_kittu_memory (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users (id) on delete cascade,
  fact text not null check (length(btrim(fact)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists console_kittu_memory_owner on public.console_kittu_memory (owner, created_at);

create table if not exists public.console_kittu_turns (
  id bigint generated always as identity primary key,
  owner uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists console_kittu_turns_owner on public.console_kittu_turns (owner, created_at desc);

create table if not exists public.console_kittu_actions (
  id uuid primary key,
  owner uuid not null references auth.users (id) on delete cascade,
  lines jsonb not null default '[]',
  changes jsonb not null default '[]',
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'cancelled', 'expired')),
  result text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index if not exists console_kittu_actions_owner on public.console_kittu_actions (owner, created_at desc);

alter table public.console_kittu_memory enable row level security;
alter table public.console_kittu_turns enable row level security;
alter table public.console_kittu_actions enable row level security;
revoke all on public.console_kittu_memory, public.console_kittu_turns, public.console_kittu_actions from public, anon, authenticated;

commit;

select * from (
  select 1 as n, 'Kittu remembers what you tell it' as item,
    case when exists (select 1 from pg_class where relname = 'console_kittu_memory' and relrowsecurity) then 'OK' else 'CHECK' end as result
  union all
  select 2, 'Kittu remembers the recent chat',
    case when exists (select 1 from pg_class where relname = 'console_kittu_turns' and relrowsecurity) then 'OK' else 'CHECK' end
  union all
  select 3, 'changes wait for your Yes',
    case when exists (select 1 from pg_class where relname = 'console_kittu_actions' and relrowsecurity) then 'OK' else 'CHECK' end
) checks
order by n;
