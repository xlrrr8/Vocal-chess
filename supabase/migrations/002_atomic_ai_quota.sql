-- Vocal Chess 3.0 — Phase 1 (Security-Hardened): Globally Atomic AI Quota & Concurrency Ledger
-- Provides TRUE ACID global atomicity across all Cloudflare edge PoPs on the
-- Supabase Free Tier (₹0) — no eventually consistent KV race conditions!
--
-- SECURITY INVARIANTS:
--   1. ZERO caller-overridable policy parameters on acquire_ai_quota_lease().
--      Callers CANNOT override require_admin, quota limits, user identity, or lease duration.
--   2. Server-only immutable policy lives in public.ai_quota_policy (revoked from public/anon/authenticated).
--   3. All SECURITY DEFINER functions use `set search_path = ''` with fully qualified identifiers.
--   4. Authenticated identity comes strictly from auth.uid(), and email_confirmed_at is verified server-side.
--   5. Auth, email verification, and admin checks run BEFORE acquiring pg_advisory_xact_lock
--      so unauthorized callers cannot contend on the global lock.
--   6. Releasing a lease NEVER decrements quota counters; only clears the caller's own in-flight lock.
--   7. Safe to re-run (idempotent) in Supabase SQL Editor. Never expose service_role keys.

-- ---------------------------------------------------------------------------
-- 1. Server-Only Quota Policy Table (Singleton Row — NO Client Access!)
-- ---------------------------------------------------------------------------
create table if not exists public.ai_quota_policy (
  id smallint primary key check (id = 1),
  require_admin boolean not null default true,
  user_hourly_limit integer not null default 5 check (user_hourly_limit between 1 and 100),
  user_daily_limit integer not null default 10 check (user_daily_limit between 1 and 500),
  global_daily_limit integer not null default 80 check (global_daily_limit between 1 and 1000),
  max_global_inflight integer not null default 2 check (max_global_inflight between 1 and 10),
  lease_seconds integer not null default 25 check (lease_seconds between 5 and 60),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.ai_quota_policy enable row level security;
revoke all on public.ai_quota_policy from public, anon, authenticated;

insert into public.ai_quota_policy (
  id, require_admin, user_hourly_limit, user_daily_limit,
  global_daily_limit, max_global_inflight, lease_seconds
)
values (1, true, 5, 10, 80, 2, 25)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Atomic Quota Buckets & Concurrency Leases (NO Direct Client Access!)
-- ---------------------------------------------------------------------------
create table if not exists public.ai_quota_buckets (
  bucket_key text primary key check (pg_catalog.char_length(bucket_key) <= 160),
  request_count integer not null default 0 check (request_count >= 0),
  window_expires_at timestamptz not null,
  updated_at timestamptz not null default pg_catalog.now()
);

create index if not exists idx_ai_quota_buckets_expiry
  on public.ai_quota_buckets (window_expires_at);

create table if not exists public.ai_concurrency_leases (
  user_id uuid primary key references auth.users(id) on delete cascade,
  lease_id uuid not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default pg_catalog.now()
);

alter table public.ai_quota_buckets enable row level security;
alter table public.ai_concurrency_leases enable row level security;

revoke all on public.ai_quota_buckets from public, anon, authenticated;
revoke all on public.ai_concurrency_leases from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Remove Old Parameterized Overload (Prevents Policy-Override Bypass!)
-- ---------------------------------------------------------------------------
drop function if exists public.acquire_ai_quota_lease(
  integer, integer, integer, integer, integer, boolean
);

-- ---------------------------------------------------------------------------
-- 4. Hardened Zero-Parameter Atomic Lease Acquisition
-- ---------------------------------------------------------------------------
create or replace function public.acquire_ai_quota_lease()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_verified boolean;
  v_policy public.ai_quota_policy%rowtype;
  v_is_admin boolean;
  v_now timestamptz := pg_catalog.now();
  v_day text := pg_catalog.to_char(v_now at time zone 'UTC', 'YYYY-MM-DD');
  v_hour text := pg_catalog.to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24');
  v_k_uh text;
  v_k_ud text;
  v_k_gd text;
  v_uh integer;
  v_ud integer;
  v_gd integer;
  v_active_global integer;
  v_lease_id uuid := pg_catalog.gen_random_uuid();
begin
  -- Step 1: Strictly require authenticated identity (never caller-supplied).
  if v_uid is null then
    return pg_catalog.jsonb_build_object(
      'allowed', false, 'status', 401, 'code', 'AUTH_REQUIRED',
      'error', 'Authentication required.'
    );
  end if;

  -- Step 2: Require verified email even on direct RPC calls.
  select exists (
    select 1 from auth.users u
    where u.id = v_uid and u.email_confirmed_at is not null
  ) into v_verified;

  if not v_verified then
    return pg_catalog.jsonb_build_object(
      'allowed', false, 'status', 401, 'code', 'EMAIL_UNVERIFIED',
      'error', 'Verify your email address before using online AI.'
    );
  end if;

  -- Step 3: Load immutable server-side policy (fail closed if missing).
  select * into v_policy from public.ai_quota_policy p where p.id = 1;
  if not found then
    return pg_catalog.jsonb_build_object(
      'allowed', false, 'status', 503, 'code', 'POLICY_UNAVAILABLE',
      'error', 'AI quota policy is not initialized.'
    );
  end if;

  -- Step 4: Enforce administrator requirement BEFORE taking global advisory lock.
  if v_policy.require_admin then
    select exists (
      select 1 from public.user_roles r
      where r.user_id = v_uid and r.role = 'admin'
    ) into v_is_admin;

    if not v_is_admin then
      return pg_catalog.jsonb_build_object(
        'allowed', false, 'status', 403, 'code', 'ADMIN_REQUIRED',
        'error', 'Generative AI access is currently restricted to administrators.'
      );
    end if;
  end if;

  -- Step 5: Serialize global concurrency & counter checks inside transaction.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('vocal_chess_ai_global_quota')
  );

  -- Step 6: Purge expired concurrency leases and old expired buckets (bounded free-tier storage).
  delete from public.ai_concurrency_leases l where l.expires_at <= v_now;
  delete from public.ai_quota_buckets b where b.window_expires_at <= v_now - interval '1 day';

  -- Step 7: Enforce per-user single-flight concurrency lock.
  if exists (select 1 from public.ai_concurrency_leases l where l.user_id = v_uid) then
    return pg_catalog.jsonb_build_object(
      'allowed', false, 'status', 503, 'code', 'USER_BUSY',
      'error', 'Another AI request for your account is already running.',
      'retryAfter', 2
    );
  end if;

  -- Step 8: Enforce global concurrency ceiling.
  select pg_catalog.count(*)::integer into v_active_global from public.ai_concurrency_leases;
  if v_active_global >= v_policy.max_global_inflight then
    return pg_catalog.jsonb_build_object(
      'allowed', false, 'status', 503, 'code', 'SERVER_BUSY',
      'error', 'AI coach is temporarily busy. Using offline coaching.',
      'retryAfter', 3
    );
  end if;

  -- Step 9: Read fixed UTC hourly/daily counters atomically.
  v_k_uh := pg_catalog.format('u:%s:h:%s', v_uid, v_hour);
  v_k_ud := pg_catalog.format('u:%s:d:%s', v_uid, v_day);
  v_k_gd := pg_catalog.format('global:d:%s', v_day);

  select coalesce((
    select b.request_count from public.ai_quota_buckets b
    where b.bucket_key = v_k_uh and b.window_expires_at > v_now
  ), 0) into v_uh;

  select coalesce((
    select b.request_count from public.ai_quota_buckets b
    where b.bucket_key = v_k_ud and b.window_expires_at > v_now
  ), 0) into v_ud;

  select coalesce((
    select b.request_count from public.ai_quota_buckets b
    where b.bucket_key = v_k_gd and b.window_expires_at > v_now
  ), 0) into v_gd;

  if v_uh >= v_policy.user_hourly_limit then
    return pg_catalog.jsonb_build_object(
      'allowed', false, 'status', 429, 'code', 'USER_HOURLY_LIMIT',
      'error', 'Hourly AI limit reached.', 'retryAfter', 1800
    );
  end if;

  if v_ud >= v_policy.user_daily_limit then
    return pg_catalog.jsonb_build_object(
      'allowed', false, 'status', 429, 'code', 'USER_DAILY_LIMIT',
      'error', 'Daily AI limit reached for your account.', 'retryAfter', 3600
    );
  end if;

  if v_gd >= v_policy.global_daily_limit then
    return pg_catalog.jsonb_build_object(
      'allowed', false, 'status', 429, 'code', 'GLOBAL_DAILY_LIMIT',
      'error', 'Daily global AI budget reached.', 'retryAfter', 3600
    );
  end if;

  -- Step 10: Atomically increment fixed-window buckets & insert lease.
  -- Keep window_expires_at fixed while window is active (prevents sliding-window drift).
  insert into public.ai_quota_buckets (bucket_key, request_count, window_expires_at, updated_at)
    values (v_k_uh, 1, v_now + interval '2 hours', v_now)
    on conflict (bucket_key) do update set
      request_count = case
        when public.ai_quota_buckets.window_expires_at <= v_now then 1
        else public.ai_quota_buckets.request_count + 1
      end,
      window_expires_at = case
        when public.ai_quota_buckets.window_expires_at <= v_now then v_now + interval '2 hours'
        else public.ai_quota_buckets.window_expires_at
      end,
      updated_at = v_now;

  insert into public.ai_quota_buckets (bucket_key, request_count, window_expires_at, updated_at)
    values (v_k_ud, 1, v_now + interval '26 hours', v_now)
    on conflict (bucket_key) do update set
      request_count = case
        when public.ai_quota_buckets.window_expires_at <= v_now then 1
        else public.ai_quota_buckets.request_count + 1
      end,
      window_expires_at = case
        when public.ai_quota_buckets.window_expires_at <= v_now then v_now + interval '26 hours'
        else public.ai_quota_buckets.window_expires_at
      end,
      updated_at = v_now;

  insert into public.ai_quota_buckets (bucket_key, request_count, window_expires_at, updated_at)
    values (v_k_gd, 1, v_now + interval '26 hours', v_now)
    on conflict (bucket_key) do update set
      request_count = case
        when public.ai_quota_buckets.window_expires_at <= v_now then 1
        else public.ai_quota_buckets.request_count + 1
      end,
      window_expires_at = case
        when public.ai_quota_buckets.window_expires_at <= v_now then v_now + interval '26 hours'
        else public.ai_quota_buckets.window_expires_at
      end,
      updated_at = v_now;

  insert into public.ai_concurrency_leases (user_id, lease_id, expires_at, created_at)
    values (
      v_uid,
      v_lease_id,
      v_now + pg_catalog.make_interval(secs => v_policy.lease_seconds),
      v_now
    );

  return pg_catalog.jsonb_build_object(
    'allowed', true,
    'leaseId', v_lease_id,
    'remainingUserDaily', pg_catalog.greatest(0, v_policy.user_daily_limit - (v_ud + 1)),
    'remainingGlobalDaily', pg_catalog.greatest(0, v_policy.global_daily_limit - (v_gd + 1))
  );
end $$;

-- ---------------------------------------------------------------------------
-- 5. Atomic Lease Release (Owner-Only, Never Decrements Quota Counters!)
-- ---------------------------------------------------------------------------
create or replace function public.release_ai_quota_lease(p_lease_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or p_lease_id is null then
    return;
  end if;
  delete from public.ai_concurrency_leases l
  where l.user_id = v_uid and l.lease_id = p_lease_id;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Admin-Only Quota Summary Readout (For Admin Console Monitoring)
-- ---------------------------------------------------------------------------
create or replace function public.get_ai_quota_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_now timestamptz := pg_catalog.now();
  v_day text := pg_catalog.to_char(v_now at time zone 'UTC', 'YYYY-MM-DD');
  v_policy public.ai_quota_policy%rowtype;
  v_gd integer;
  v_active integer;
begin
  if v_uid is null or not exists (
    select 1 from public.user_roles r where r.user_id = v_uid and r.role = 'admin'
  ) then
    raise exception 'permission denied: admin role required' using errcode = '42501';
  end if;

  select * into v_policy from public.ai_quota_policy p where p.id = 1;
  select coalesce((
    select b.request_count from public.ai_quota_buckets b
    where b.bucket_key = pg_catalog.format('global:d:%s', v_day)
      and b.window_expires_at > v_now
  ), 0) into v_gd;
  select pg_catalog.count(*)::integer into v_active
    from public.ai_concurrency_leases l where l.expires_at > v_now;

  return pg_catalog.jsonb_build_object(
    'globalUsedToday', v_gd,
    'globalDailyLimit', coalesce(v_policy.global_daily_limit, 80),
    'userHourlyLimit', coalesce(v_policy.user_hourly_limit, 5),
    'userDailyLimit', coalesce(v_policy.user_daily_limit, 10),
    'requireAdmin', coalesce(v_policy.require_admin, true),
    'activeLeases', v_active,
    'utcDay', v_day
  );
end $$;

-- ---------------------------------------------------------------------------
-- 7. Strict Least-Privilege Execution Grants (ZERO anon/public Access!)
-- ---------------------------------------------------------------------------
revoke execute on function public.acquire_ai_quota_lease() from public, anon;
grant execute on function public.acquire_ai_quota_lease() to authenticated;

revoke execute on function public.release_ai_quota_lease(uuid) from public, anon;
grant execute on function public.release_ai_quota_lease(uuid) to authenticated;

revoke execute on function public.get_ai_quota_summary() from public, anon;
grant execute on function public.get_ai_quota_summary() to authenticated;
