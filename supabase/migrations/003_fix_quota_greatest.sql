-- Vocal Chess 3.0 - Corrective Migration 003: Fix PostgreSQL 42883 in acquire_ai_quota_lease()
--
-- ROOT CAUSE:
--   In PostgreSQL, GREATEST(...) and LEAST(...) are SQL syntax expressions (like COALESCE),
--   NOT functions inside pg_catalog. Calling pg_catalog.greatest(integer, integer) raises:
--     ERROR 42883: function pg_catalog.greatest(integer, integer) does not exist
--   (Non-admin callers returned ADMIN_REQUIRED before reaching the return statement,
--   so only admin lease acquisition hit line 265.)
--
-- MINIMAL FIX:
--   - Replaces ONLY public.acquire_ai_quota_lease() with plain greatest(...)
--   - Casts pg_catalog.hashtext(...)::bigint explicitly for pg_advisory_xact_lock(bigint)
--   - Touches NO tables, NO existing account data, NO roles, NO quota counters
--   - Preserves zero-parameter signature, set search_path = '', email_confirmed_at check,
--     admin-only policy lookup, fixed UTC windows, bounded cleanup, and exact grants.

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

  -- Step 5: Serialize global concurrency and counter checks inside transaction.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('vocal_chess_ai_global_quota')::bigint
  );

  -- Step 6: Purge expired concurrency leases and old expired buckets.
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

  -- Step 10: Atomically increment fixed-window buckets and insert lease.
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

  -- NOTE: Use plain SQL keyword greatest(...), NOT pg_catalog.greatest(...).
  return pg_catalog.jsonb_build_object(
    'allowed', true,
    'leaseId', v_lease_id,
    'remainingUserDaily', greatest(0, v_policy.user_daily_limit - (v_ud + 1)),
    'remainingGlobalDaily', greatest(0, v_policy.global_daily_limit - (v_gd + 1))
  );
end $$;

-- Re-confirm strict least-privilege grants (zero anon/public access).
revoke execute on function public.acquire_ai_quota_lease() from public, anon;
grant execute on function public.acquire_ai_quota_lease() to authenticated;
