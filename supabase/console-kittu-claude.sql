-- Kittu on Claude and the Claude connector (MCP): its memory for each person, the recent chat (shared by the console and Telegram), and changes waiting for a Yes.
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

-- Connector links for Claude (MCP). Only a hash of each link's secret is kept.
create table if not exists public.console_mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  token_hash text not null unique,
  label text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists console_mcp_tokens_user on public.console_mcp_tokens (user_id);

alter table public.console_kittu_memory enable row level security;
alter table public.console_mcp_tokens enable row level security;
alter table public.console_kittu_turns enable row level security;
alter table public.console_kittu_actions enable row level security;
revoke all on public.console_kittu_memory, public.console_kittu_turns, public.console_kittu_actions, public.console_mcp_tokens from public, anon, authenticated;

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
  union all
  select 4, 'Claude can connect with your own link',
    case when exists (select 1 from pg_class where relname = 'console_mcp_tokens' and relrowsecurity) then 'OK' else 'CHECK' end
) checks
order by n;
