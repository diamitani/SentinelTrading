-- ============================================================================
-- SENTINEL TRADING — SUPABASE POSTGRESQL SCHEMA + ROW LEVEL SECURITY (RLS)
-- Paste this into your Supabase Dashboard -> SQL Editor -> Run.
-- Works on Supabase Free Tier (zero GCP billing required).
-- ============================================================================

-- 1. User profiles (experience level & starting paper budget)
create table if not exists public.sentinel_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null default '',
  full_name text not null default 'Trader',
  plan text not null default 'beginner',
  starting_budget double precision not null default 1000,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Virtual paper portfolios (cash balance, broker tracker, open positions, closed trade log)
create table if not exists public.sentinel_portfolios (
  user_id uuid primary key references auth.users(id) on delete cascade,
  starting_budget double precision not null default 1000,
  cash_balance double precision not null default 1000,
  linked_broker text not null default 'Paper Practice Account',
  positions jsonb not null default '[]'::jsonb,
  closed_trades jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- 3. Ask Sentinel research threads & history
create table if not exists public.sentinel_research_threads (
  user_id uuid not null references auth.users(id) on delete cascade,
  thread_id text not null,
  title text not null,
  turns jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, thread_id)
);

create index if not exists idx_sentinel_threads_user_updated
  on public.sentinel_research_threads (user_id, updated_at desc);

-- ============================================================================
-- ROW LEVEL SECURITY (STRICT PER-USER ISOLATION)
-- ============================================================================
alter table public.sentinel_profiles enable row level security;
alter table public.sentinel_portfolios enable row level security;
alter table public.sentinel_research_threads enable row level security;

drop policy if exists "Users read own profile" on public.sentinel_profiles;
drop policy if exists "Users insert own profile" on public.sentinel_profiles;
drop policy if exists "Users update own profile" on public.sentinel_profiles;
create policy "Users read own profile"
  on public.sentinel_profiles for select
  using (auth.uid() = id);
create policy "Users insert own profile"
  on public.sentinel_profiles for insert
  with check (auth.uid() = id);
create policy "Users update own profile"
  on public.sentinel_profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "Users manage own portfolio" on public.sentinel_portfolios;
create policy "Users manage own portfolio"
  on public.sentinel_portfolios for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own research threads" on public.sentinel_research_threads;
create policy "Users manage own research threads"
  on public.sentinel_research_threads for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
