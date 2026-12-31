-- Vocal Chess 3.0 — Phase 1: Globally Atomic AI Quota & Concurrency Ledger
-- Provides TRUE ACID global atomicity across all Cloudflare edge PoPs on the
-- Supabase Free Tier (₹0) — no eventually consistent KV race conditions!
-- SECURITY: Only execute in Supabase SQL Editor. Never expose service_role keys.

-- ---------------------------------------------------------------------------
-- 1. Atomic Quota Buckets & Concurrency Table (No direct client access!)
-- ---------------------------------------------------------------------------
create table if not exists public.ai_quota_buckets (
  bucket_key text primary key check (char_length(bucket_key) <= 160),
  request_count integer not null default 0 check (request_count >= 0),
  window_expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.ai_concurrency_leases (
  user_id uuid primary key references auth.users(id) on delete cascade,
  lease_id uuid not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.ai_quota_buckets enable row level security;
alter table public.ai_concurrency_leases enable row level security;

-- Lock down direct table access completely — mutations occur ONLY via SECURITY DEFINER RPC.
revoke all on public.ai_quota_buckets from public, anon, authenticated;
revoke all on public.ai_concurrency_leases from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Atomic Lease Acquisition (Row-Level Locking, Admin-Only Option)
-- ---------------------------------------------------------------------------
create or replace function public.acquire_ai_quota_lease(
  p_user_hourly_limit integer default 5,
  p_user_daily_limit integer default 10,
  p_global_daily_limit integer default 80,
  p_max_global_inflight integer default 2,
  p_lease_seconds integer default 25,
  p_require_admin boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_admin boolean;
  v_now timestamptz := now();
  v_day text := to_char(v_now at time zone 'UTC', 'YYYY-MM-DD');
  v_hour text := to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24');
  v_k_uh text;
  v_k_ud text;
  v_k_gd text;
  v_uh integer;
  v_ud integer;
  v_gd integer;
  v_active_global integer;
  v_lease_id uuid := gen_random_uuid();
begin
  if v_uid is null then
    return jsonb_build_object('allowed', false, 'status', 401, 'code', 'AUTH_REQUIRED', 'error', 'Authentication required.');
  end if;

  if p_require_admin then
    select exists (
      select 1 from public.user_roles where user_id = v_uid and role = 'admin'
    ) into v_is_admin;
    if not v_is_admin then
      return jsonb_build_object('allowed', false, 'status', 403, 'code', 'ADMIN_REQUIRED', 'error', 'Generative AI access is currently restricted to administrators.');
    end if;
  end if;

  -- Serialize global concurrency check using a transaction-scoped advisory lock.
  perform pg_advisory_xact_lock(hashtext('vocal_chess_ai_global_quota'));

  -- Purge expired concurrency leases atomically.
  delete from public.ai_concurrency_leases where expires_at <= v_now;

  -- Enforce per-user single-flight concurrency lock.
  if exists (select 1 from public.ai_concurrency_leases where user_id = v_uid) then
    return jsonb_build_object('allowed', false, 'status', 503, 'code', 'USER_BUSY', 'error', 'Another AI request for your account is already running.', 'retryAfter', 2);
  end if;

  -- Enforce global concurrency ceiling.
  select count(*) into v_active_global from public.ai_concurrency_leases;
  if v_active_global >= p_max_global_inflight then
    return jsonb_build_object('allowed', false, 'status', 503, 'code', 'SERVER_BUSY', 'error', 'AI coach is temporarily busy. Using offline coaching.', 'retryAfter', 3);
  end if;

  -- Check & read current counts atomically.
  v_k_uh := format('u:%s:h:%s', v_uid, v_hour);
  v_k_ud := format('u:%s:d:%s', v_uid, v_day);
  v_k_gd := format('global:d:%s', v_day);

  select coalesce((select request_count from public.ai_quota_buckets where bucket_key = v_k_uh and window_expires_at > v_now), 0) into v_uh;
  select coalesce((select request_count from public.ai_quota_buckets where bucket_key = v_k_ud and window_expires_at > v_now), 0) into v_ud;
  select coalesce((select request_count from public.ai_quota_buckets where bucket_key = v_k_gd and window_expires_at > v_now), 0) into v_gd;

  if v_uh >= p_user_hourly_limit then
    return jsonb_build_object('allowed', false, 'status', 429, 'code', 'USER_HOURLY_LIMIT', 'error', 'Hourly AI limit reached.', 'retryAfter', 1800);
  end if;
  if v_ud >= p_user_daily_limit then
    return jsonb_build_object('allowed', false, 'status', 429, 'code', 'USER_DAILY_LIMIT', 'error', 'Daily AI limit reached for your account.', 'retryAfter', 3600);
  end if;
  if v_gd >= p_global_daily_limit then
    return jsonb_build_object('allowed', false, 'status', 429, 'code', 'GLOBAL_DAILY_LIMIT', 'error', 'Daily global AI budget reached.', 'retryAfter', 3600);
  end if;

  -- Commit increments & lease atomically inside the same transaction.
  insert into public.ai_quota_buckets (bucket_key, request_count, window_expires_at, updated_at)
    values (v_k_uh, 1, v_now + interval '2 hours', v_now)
    on conflict (bucket_key) do update set
      request_count = case when ai_quota_buckets.window_expires_at <= v_now then 1 else ai_quota_buckets.request_count + 1 end,
      window_expires_at = v_now + interval '2 hours',
      updated_at = v_now;

  insert into public.ai_quota_buckets (bucket_key, request_count, window_expires_at, updated_at)
    values (v_k_ud, 1, v_now + interval '26 hours', v_now)
    on conflict (bucket_key) do update set
      request_count = case when ai_quota_buckets.window_expires_at <= v_now then 1 else ai_quota_buckets.request_count + 1 end,
      window_expires_at = v_now + interval '26 hours',
      updated_at = v_now;

  insert into public.ai_quota_buckets (bucket_key, request_count, window_expires_at, updated_at)
    values (v_k_gd, 1, v_now + interval '26 hours', v_now)
    on conflict (bucket_key) do update set
      request_count = case when ai_quota_buckets.window_expires_at <= v_now then 1 else ai_quota_buckets.request_count + 1 end,
      window_expires_at = v_now + interval '26 hours',
      updated_at = v_now;

  insert into public.ai_concurrency_leases (user_id, lease_id, expires_at, created_at)
    values (v_uid, v_lease_id, v_now + make_interval(secs => greatest(5, least(60, p_lease_seconds))), v_now);

  return jsonb_build_object(
    'allowed', true,
    'leaseId', v_lease_id,
    'remainingUserDaily', greatest(0, p_user_daily_limit - (v_ud + 1)),
    'remainingGlobalDaily', greatest(0, p_global_daily_limit - (v_gd + 1))
  );
end $$;

-- ---------------------------------------------------------------------------
-- 3. Atomic Lease Release (Owner-Only)
-- ---------------------------------------------------------------------------
create or replace function public.release_ai_quota_lease(p_lease_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.ai_concurrency_leases
  where user_id = auth.uid() and lease_id = p_lease_id;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Admin-Only Quota Summary Readout (For Admin Console Monitoring)
-- ---------------------------------------------------------------------------
create or replace function public.get_ai_quota_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_day text := to_char(v_now at time zone 'UTC', 'YYYY-MM-DD');
  v_gd integer;
  v_active integer;
begin
  if not exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin') then
    raise exception 'permission denied: admin role required' using errcode = '42501';
  end if;
  select coalesce((select request_count from public.ai_quota_buckets where bucket_key = format('global:d:%s', v_day) and window_expires_at > v_now), 0) into v_gd;
  select count(*) into v_active from public.ai_concurrency_leases where expires_at > v_now;
  return jsonb_build_object('globalUsedToday', v_gd, 'activeLeases', v_active, 'utcDay', v_day);
end $$;

revoke execute on function public.acquire_ai_quota_lease(integer, integer, integer, integer, integer, boolean) from public, anon;
grant execute on function public.acquire_ai_quota_lease(integer, integer, integer, integer, integer, boolean) to authenticated;

revoke execute on function public.release_ai_quota_lease(uuid) from public, anon;
grant execute on function public.release_ai_quota_lease(uuid) to authenticated;

revoke execute on function public.get_ai_quota_summary() from public, anon;
grant execute on function public.get_ai_quota_summary() to authenticated;
