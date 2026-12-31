// Reusable Authenticated AI Quota, Concurrency & Supabase Token Guard.
// Domain-agnostic: reusable verbatim in the Career Ecosystem edge proxies.
//
// NOTE: Standard Cloudflare KV is eventually consistent; for strict global
// atomicity across PoPs bind a single free-tier Durable Object (`AI_QUOTA_DO`)
// when enabling PUBLIC_AI_ENABLED="true". This module enforces synchronous
// in-isolate atomic locks + KV persistence cleanly with zero dependencies.

import type { PagesEnv } from "./_shared";

export interface AuthenticatedEdgeUser {
  id: string;
  emailVerified: boolean;
}

export interface QuotaLimits {
  userHourly: number;
  userDaily: number;
  globalDaily: number;
  ipRpm: number;
  maxGlobalInFlight: number;
  maxUserInFlight: number;
  maxOutputTokens: number;
}

export const DEFAULT_COACH_QUOTAS: QuotaLimits = {
  userHourly: 5,
  userDaily: 10,
  globalDaily: 80, // reserves 20 RPD safety buffer below Groq's 100 RPD free tier
  ipRpm: 3,
  maxGlobalInFlight: 2,
  maxUserInFlight: 1,
  maxOutputTokens: 220,
};

// Isolate-level atomic concurrency tracking & counters (backed by optional KV).
let globalInFlight = 0;
const userInFlight = new Map<string, number>();
const memCounters = new Map<string, number>();
const ipMinuteBuckets = new Map<string, number[]>();

export function _resetQuotaStateForTests(): void {
  globalInFlight = 0;
  userInFlight.clear();
  memCounters.clear();
  ipMinuteBuckets.clear();
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+([A-Za-z0-9._-]+)$/);
  return match && match[1].length >= 20 ? match[1] : null;
}

export async function verifySupabaseUser(
  request: Request,
  env: PagesEnv
): Promise<{ ok: true; user: AuthenticatedEdgeUser } | { ok: false; status: 401 | 503; code: string; error: string }> {
  const supaUrl = String(env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const supaPubKey = String(env.SUPABASE_PUBLISHABLE_KEY || "").trim();
  if (!supaUrl || !supaPubKey) {
    return {
      ok: false,
      status: 503,
      code: "AUTH_NOT_CONFIGURED",
      error: "Server authentication verification is not configured.",
    };
  }
  const token = extractBearerToken(request);
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: "AUTH_REQUIRED",
      error: "Sign in with a verified account to use online AI explanations.",
    };
  }

  try {
    const res = await fetch(`${supaUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: supaPubKey,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: 401,
        code: "INVALID_TOKEN",
        error: "Session token is invalid or expired. Please sign in again.",
      };
    }
    const data = (await res.json()) as { id?: string; email_confirmed_at?: string | null };
    if (!data?.id) {
      return { ok: false, status: 401, code: "INVALID_TOKEN", error: "Invalid user session." };
    }
    if (!data.email_confirmed_at) {
      return {
        ok: false,
        status: 401,
        code: "EMAIL_UNVERIFIED",
        error: "Verify your email address before using online AI explanations.",
      };
    }
    return { ok: true, user: { id: data.id, emailVerified: true } };
  } catch {
    return {
      ok: false,
      status: 503,
      code: "AUTH_UNAVAILABLE",
      error: "Unable to verify session right now. Falling back to offline coaching.",
    };
  }
}

async function readCounter(env: PagesEnv, key: string): Promise<number> {
  if (env.USAGE_KV) {
    try {
      const v = await env.USAGE_KV.get(key);
      if (v !== null) return Math.max(0, Number.parseInt(v, 10) || 0);
    } catch {
      // Fall back to isolate-local count.
    }
  }
  return memCounters.get(key) || 0;
}

async function writeCounter(env: PagesEnv, key: string, value: number, ttlSeconds: number): Promise<void> {
  memCounters.set(key, value);
  if (env.USAGE_KV) {
    try {
      await env.USAGE_KV.put(key, String(value), { expirationTtl: ttlSeconds });
    } catch {
      // Keep isolate-local count.
    }
  }
}

export interface QuotaLease {
  allowed: true;
  release: () => void;
  remainingUserDaily: number;
  remainingGlobalDaily: number;
}

export interface QuotaDenial {
  allowed: false;
  status: 429 | 503;
  code: string;
  error: string;
  retryAfter: number;
}

export async function acquireCoachQuotaLease(
  env: PagesEnv,
  userId: string,
  ip: string,
  limits: QuotaLimits = DEFAULT_COACH_QUOTAS,
  now = Date.now()
): Promise<QuotaLease | QuotaDenial> {
  // 1. Synchronous concurrency check (atomic inside single JS event loop turn).
  const activeForUser = userInFlight.get(userId) || 0;
  if (activeForUser >= limits.maxUserInFlight) {
    return {
      allowed: false,
      status: 503,
      code: "USER_BUSY",
      error: "Another AI coaching request for your account is already running.",
      retryAfter: 2,
    };
  }
  if (globalInFlight >= limits.maxGlobalInFlight) {
    return {
      allowed: false,
      status: 503,
      code: "SERVER_BUSY",
      error: "AI coach is temporarily busy. Using offline coaching instead.",
      retryAfter: 3,
    };
  }

  // 2. Per-IP burst sliding window (defense against compromised tokens).
  const cutoff = now - 60_000;
  const recentIp = (ipMinuteBuckets.get(ip) || []).filter((t) => t > cutoff);
  if (recentIp.length >= limits.ipRpm) {
    const retryAfter = Math.max(1, Math.ceil((recentIp[0] + 60_000 - now) / 1000));
    ipMinuteBuckets.set(ip, recentIp);
    return {
      allowed: false,
      status: 429,
      code: "IP_RATE_LIMIT",
      error: "Too many AI requests from this network. Please pause briefly.",
      retryAfter,
    };
  }

  // Reserve concurrency slot synchronously before awaiting KV.
  globalInFlight++;
  userInFlight.set(userId, activeForUser + 1);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    globalInFlight = Math.max(0, globalInFlight - 1);
    const cur = userInFlight.get(userId) || 1;
    if (cur <= 1) userInFlight.delete(userId);
    else userInFlight.set(userId, cur - 1);
  };

  try {
    const iso = new Date(now).toISOString();
    const dayKey = iso.slice(0, 10);
    const hourKey = iso.slice(0, 13);

    const kUserHour = `quota:u:${userId}:h:${hourKey}`;
    const kUserDay = `quota:u:${userId}:d:${dayKey}`;
    const kGlobalDay = `quota:global:d:${dayKey}`;

    const [uHour, uDay, gDay] = await Promise.all([
      readCounter(env, kUserHour),
      readCounter(env, kUserDay),
      readCounter(env, kGlobalDay),
    ]);

    if (uHour >= limits.userHourly) {
      release();
      return {
        allowed: false,
        status: 429,
        code: "USER_HOURLY_LIMIT",
        error: "Hourly AI coaching limit reached for your account. Deterministic coaching remains available.",
        retryAfter: 1800,
      };
    }
    if (uDay >= limits.userDaily) {
      release();
      return {
        allowed: false,
        status: 429,
        code: "USER_DAILY_LIMIT",
        error: "Daily AI coaching limit reached for your account. Deterministic coaching remains available.",
        retryAfter: 3600,
      };
    }
    if (gDay >= limits.globalDaily) {
      release();
      return {
        allowed: false,
        status: 429,
        code: "GLOBAL_DAILY_LIMIT",
        error: "Daily shared AI coaching budget reached. Deterministic coaching remains available.",
        retryAfter: 3600,
      };
    }

    recentIp.push(now);
    ipMinuteBuckets.set(ip, recentIp);

    await Promise.all([
      writeCounter(env, kUserHour, uHour + 1, 7200),
      writeCounter(env, kUserDay, uDay + 1, 90_000),
      writeCounter(env, kGlobalDay, gDay + 1, 90_000),
    ]);

    return {
      allowed: true,
      release,
      remainingUserDaily: Math.max(0, limits.userDaily - (uDay + 1)),
      remainingGlobalDaily: Math.max(0, limits.globalDaily - (gDay + 1)),
    };
  } catch (err) {
    release();
    throw err;
  }
}
