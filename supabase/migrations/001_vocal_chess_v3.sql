-- Vocal Chess 3.0 — Supabase PostgreSQL Schema & Row Level Security (RLS)
-- Free-tier compatible (500 MB DB, 50K MAUs, no paid extensions required).
-- SECURITY: Never expose SUPABASE_SERVICE_ROLE_KEY in frontend code.
-- Execute inside Supabase SQL Editor (or `supabase db push`) ONLY after creating a project.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Enums & Helpers
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('user', 'coach', 'admin');
exception when duplicate_object then null; end $$;

create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 2. User Roles (isolated from profiles so users cannot self-escalate!)
-- ---------------------------------------------------------------------------
create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.app_role not null default 'user',
  assigned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.is_admin(check_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  -- Only allow checking the calling user's own admin status (prevents cross-user UUID probing).
  select check_user_id is not distinct from auth.uid()
    and exists (
      select 1 from public.user_roles
      where user_id = auth.uid() and role = 'admin'
    );
$$;

-- ---------------------------------------------------------------------------
-- 3. Profiles & Preferences
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 80),
  avatar_url text check (avatar_url is null or char_length(avatar_url) <= 500),
  skill_level text not null default 'beginner' check (skill_level in ('beginner', 'intermediate', 'advanced')),
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferred_mode text not null default 'beginner'
    check (preferred_mode in ('visually-impaired', 'physically-disabled', 'beginner', 'normal')),
  preferred_color text not null default 'w' check (preferred_color in ('w', 'b')),
  difficulty text not null default 'easy' check (difficulty in ('easy', 'medium', 'hard', 'expert')),
  speech_locale text not null default 'en-IN',
  announce_moves boolean not null default true,
  animations boolean not null default true,
  hints_enabled boolean not null default true,
  legal_highlights boolean not null default true,
  online_ai_opt_in boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 4. Games, History & Aggregated Statistics
-- ---------------------------------------------------------------------------
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('visually-impaired', 'physically-disabled', 'beginner', 'normal')),
  player_color text not null check (player_color in ('w', 'b')),
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard', 'expert')),
  is_ai_mode boolean not null default true,
  result text not null default '*' check (result in ('1-0', '0-1', '1/2-1/2', '*')),
  move_count integer not null default 0 check (move_count >= 0),
  pgn text not null check (char_length(pgn) <= 102400),
  fen text not null check (char_length(fen) <= 128),
  avg_cpl integer check (avg_cpl is null or avg_cpl >= 0),
  blunders integer not null default 0 check (blunders >= 0),
  mistakes integer not null default 0 check (mistakes >= 0),
  inaccuracies integer not null default 0 check (inaccuracies >= 0),
  opening_san text check (opening_san is null or char_length(opening_san) <= 20),
  status text not null default 'in_progress' check (status in ('in_progress', 'completed', 'abandoned')),
  client_sync_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, client_sync_id)
);

create index if not exists idx_games_user_updated on public.games (user_id, updated_at desc);

create table if not exists public.player_statistics (
  user_id uuid primary key references auth.users(id) on delete cascade,
  games_played integer not null default 0 check (games_played >= 0),
  games_won integer not null default 0 check (games_won >= 0),
  games_lost integer not null default 0 check (games_lost >= 0),
  games_drawn integer not null default 0 check (games_drawn >= 0),
  exercises_completed integer not null default 0 check (exercises_completed >= 0),
  total_blunders integer not null default 0 check (total_blunders >= 0),
  total_mistakes integer not null default 0 check (total_mistakes >= 0),
  total_inaccuracies integer not null default 0 check (total_inaccuracies >= 0),
  avg_cpl_overall integer check (avg_cpl_overall is null or avg_cpl_overall >= 0),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 5. Learning Profiles, Mistakes & Practice History
-- ---------------------------------------------------------------------------
create table if not exists public.learning_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  schema_version integer not null default 1,
  opening_habits jsonb not null default '{}'::jsonb,
  recurring_weaknesses jsonb not null default '{}'::jsonb,
  missed_opportunities integer not null default 0 check (missed_opportunities >= 0),
  verbosity text not null default 'normal' check (verbosity in ('simple', 'normal', 'concise')),
  updated_at timestamptz not null default now()
);

create table if not exists public.mistakes_weaknesses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id uuid references public.games(id) on delete set null,
  client_mistake_id text,
  before_fen text not null check (char_length(before_fen) <= 128),
  played_san text not null check (char_length(played_san) <= 20),
  best_move_san text not null check (char_length(best_move_san) <= 20),
  centipawn_loss integer not null check (centipawn_loss >= 0),
  classification text not null check (classification in ('inaccuracy', 'mistake', 'blunder')),
  weakness_tag text not null default 'tactical' check (char_length(weakness_tag) <= 40),
  reviewed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, client_mistake_id)
);

create index if not exists idx_mistakes_user on public.mistakes_weaknesses (user_id, created_at desc);

create table if not exists public.practice_exercises (
  id text primary key,
  category text not null check (category in ('tactical', 'opening', 'mistake_revision', 'endgame')),
  title text not null check (char_length(title) <= 120),
  prompt text not null check (char_length(prompt) <= 400),
  fen text not null check (char_length(fen) <= 128),
  solution_san text not null check (char_length(solution_san) <= 20),
  hints jsonb not null default '[]'::jsonb,
  difficulty text not null default 'easy' check (difficulty in ('easy', 'medium', 'hard', 'expert')),
  created_by uuid references auth.users(id) on delete set null,
  is_public boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.practice_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  exercise_id text not null,
  attempts integer not null default 1 check (attempts >= 1),
  hints_used integer not null default 0 check (hints_used >= 0),
  completed_at timestamptz not null default now(),
  unique (user_id, exercise_id)
);

-- ---------------------------------------------------------------------------
-- 6. Account-Based AI Learning Memory (Minimized, No Raw PII)
-- ---------------------------------------------------------------------------
create table if not exists public.ai_learning_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  topic text not null check (char_length(topic) <= 80),
  summary text not null check (char_length(summary) <= 400),
  source_kind text not null check (source_kind in ('game_analysis', 'practice', 'coaching_session', 'user_goal')),
  confidence real not null default 1.0 check (confidence >= 0 and confidence <= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ai_memory_user on public.ai_learning_memory (user_id, updated_at desc);

-- ---------------------------------------------------------------------------
-- 7. Client Telemetry & Server Audit Events (Admin Console)
-- SECURITY: Client-submitted rows (source = 'client_telemetry') are UNTRUSTED
-- operational telemetry, NOT authoritative security audit records. Only
-- trusted server code / triggers / service_role may write 'server_audit'.
-- ---------------------------------------------------------------------------
create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references auth.users(id) on delete set null,
  source text not null default 'client_telemetry' check (source in ('client_telemetry', 'server_audit')),
  event_type text not null check (char_length(event_type) <= 60),
  severity text not null default 'info' check (severity in ('info', 'warn', 'error')),
  summary text not null check (char_length(summary) <= 240),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 8. Triggers (updated_at + automatic user bootstrap)
-- ---------------------------------------------------------------------------
do $$ declare tbl text;
begin
  foreach tbl in array array[
    'user_roles','profiles','user_preferences','games',
    'player_statistics','learning_profiles','ai_learning_memory'
  ] loop
    execute format('drop trigger if exists trg_%s_updated on public.%I', tbl, tbl);
    execute format('create trigger trg_%s_updated before update on public.%I for each row execute function public.set_updated_at()', tbl, tbl);
  end loop;
end $$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.user_roles (user_id, role) values (new.id, 'user') on conflict do nothing;
  insert into public.profiles (id, display_name)
    values (
      new.id,
      coalesce(
        nullif(left(btrim(new.raw_user_meta_data->>'display_name'), 80), ''),
        nullif(left(btrim(split_part(coalesce(new.email, ''), '@', 1)), 80), ''),
        'Player'
      )
    )
    on conflict do nothing;
  insert into public.user_preferences (user_id) values (new.id) on conflict do nothing;
  insert into public.player_statistics (user_id) values (new.id) on conflict do nothing;
  insert into public.learning_profiles (user_id) values (new.id) on conflict do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 9. Row Level Security (Strict Ownership + Admin-Only Operational Access)
-- ---------------------------------------------------------------------------
alter table public.user_roles enable row level security;
alter table public.profiles enable row level security;
alter table public.user_preferences enable row level security;
alter table public.games enable row level security;
alter table public.player_statistics enable row level security;
alter table public.learning_profiles enable row level security;
alter table public.mistakes_weaknesses enable row level security;
alter table public.practice_exercises enable row level security;
alter table public.practice_completions enable row level security;
alter table public.ai_learning_memory enable row level security;
alter table public.audit_events enable row level security;

-- user_roles: users read own role; only admins manage roles
drop policy if exists "roles_select_own_or_admin" on public.user_roles;
create policy "roles_select_own_or_admin" on public.user_roles
  for select to authenticated using (auth.uid() = user_id or public.is_admin(auth.uid()));
drop policy if exists "roles_admin_manage" on public.user_roles;
create policy "roles_admin_manage" on public.user_roles
  for all to authenticated using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

-- profiles
drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin" on public.profiles
  for select to authenticated using (auth.uid() = id or public.is_admin(auth.uid()));
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- owner-only tables
do $$ declare tbl text;
begin
  foreach tbl in array array[
    'user_preferences','games','player_statistics','learning_profiles',
    'practice_completions','ai_learning_memory'
  ] loop
    execute format('drop policy if exists "%s_owner_all" on public.%I', tbl, tbl);
    execute format(
      'create policy "%s_owner_all" on public.%I for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      tbl, tbl
    );
  end loop;
end $$;

-- mistakes_weaknesses: owner-only AND referenced game_id (if set) must also belong to caller
drop policy if exists "mistakes_weaknesses_owner_all" on public.mistakes_weaknesses;
create policy "mistakes_weaknesses_owner_all" on public.mistakes_weaknesses
  for all to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and (
      game_id is null
      or exists (select 1 from public.games g where g.id = game_id and g.user_id = auth.uid())
    )
  );

-- practice_exercises: separate anon policy (NEVER calls is_admin!) vs authenticated policy
drop policy if exists "exercises_read_public" on public.practice_exercises;
drop policy if exists "exercises_read_public_anon" on public.practice_exercises;
create policy "exercises_read_public_anon" on public.practice_exercises
  for select to anon using (is_public = true);
drop policy if exists "exercises_read_authenticated" on public.practice_exercises;
create policy "exercises_read_authenticated" on public.practice_exercises
  for select to authenticated using (is_public = true or auth.uid() = created_by or public.is_admin(auth.uid()));
drop policy if exists "exercises_admin_write" on public.practice_exercises;
create policy "exercises_admin_write" on public.practice_exercises
  for all to authenticated using (public.is_admin(auth.uid())) with check (public.is_admin(auth.uid()));

-- audit_events: admins read; clients may ONLY insert untrusted client_telemetry rows for themselves
drop policy if exists "audit_admin_read" on public.audit_events;
create policy "audit_admin_read" on public.audit_events
  for select to authenticated using (public.is_admin(auth.uid()));
drop policy if exists "audit_insert_self" on public.audit_events;
create policy "audit_insert_self" on public.audit_events
  for insert to authenticated with check (auth.uid() = actor_id and source = 'client_telemetry');

-- ---------------------------------------------------------------------------
-- 10. Explicit API Grants (Least-Privilege — Modern Supabase Best Practice)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;

-- Revoke broad default privileges from anonymous callers on private tables.
revoke all on public.user_roles from anon;
revoke all on public.profiles from anon;
revoke all on public.user_preferences from anon;
revoke all on public.games from anon;
revoke all on public.player_statistics from anon;
revoke all on public.learning_profiles from anon;
revoke all on public.mistakes_weaknesses from anon;
revoke all on public.practice_completions from anon;
revoke all on public.ai_learning_memory from anon;
revoke all on public.audit_events from anon;

-- Anonymous users may only read the public practice catalog.
revoke all on public.practice_exercises from anon;
grant select on public.practice_exercises to anon, authenticated;

-- Authenticated users get only the minimum table privileges (further scoped by RLS).
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.user_roles to authenticated;
grant select, insert, update, delete on public.user_preferences to authenticated;
grant select, insert, update, delete on public.games to authenticated;
grant select, insert, update, delete on public.player_statistics to authenticated;
grant select, insert, update, delete on public.learning_profiles to authenticated;
grant select, insert, update, delete on public.mistakes_weaknesses to authenticated;
grant select, insert, update, delete on public.practice_completions to authenticated;
grant select, insert, update, delete on public.ai_learning_memory to authenticated;
grant select, insert on public.audit_events to authenticated;
grant insert, update, delete on public.practice_exercises to authenticated;

-- Helper & trigger function execution grants (never expose SECURITY DEFINER broadly).
revoke execute on function public.is_admin(uuid) from public;
revoke execute on function public.is_admin(uuid) from anon;
grant execute on function public.is_admin(uuid) to authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 11. Seed Public Starter Practice Exercise (Idempotent)
-- ---------------------------------------------------------------------------
insert into public.practice_exercises (id, category, title, prompt, fen, solution_san, hints, difficulty, is_public)
values (
  'fools-mate-01',
  'tactical',
  'Find Checkmate in One',
  'White played 1. f3 e5 2. g4. Find Black''s immediate checkmate move.',
  'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
  'Qh4#',
  '["Look along the weakened e1-h4 diagonal.","Bring the Black queen out with check.","Play the queen to h4 for checkmate."]'::jsonb,
  'easy',
  true
)
on conflict (id) do nothing;
