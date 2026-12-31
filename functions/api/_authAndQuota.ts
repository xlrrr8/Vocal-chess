// Reusable Authenticated AI Quota, Admin RBAC & Transactional Atomic Quota Guard.
// Domain-agnostic: reusable verbatim in the Career Ecosystem edge proxies.
//
// GLOBAL ATOMICITY:
//   When SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY + authenticated user JWT are present,
//   calls transactional PostgreSQL RPC `acquire_ai_quota_lease` / `release_ai_quota_lease`
//   (pg_advisory_xact_lock + row constraints — TRUE ACID atomicity across all edge PoPs at ₹0).
//   NEVER trusts eventually consistent KV or isolate-local memory for global production caps.

import type { PagesEnv } from "./_shared";

export interface AuthenticatedEdgeUser {
  id: string;
  emailVerified: boolean;
  role: "user" | "coach" | "admin";
  accessToken: string;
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

// Local unit-test / burst-defense state (NOT used as the sole global cap in production!).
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

export function isAdminOnlyAiEnabled(env: PagesEnv): boolean {
  return String(env.ADMIN_ONLY_AI ?? "true").toLowerCase() !== "false";
}

export async function verifySupabaseUser(
  request: Request,
  env: PagesEnv
): Promise<
  | { ok: true; user: AuthenticatedEdgeUser }
  | { ok: false; status: 401 | 403 | 503; code: string; error: string }
> {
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

    // Fetch authoritative role server-side from public.user_roles (RLS allows reading own row).
    let role: AuthenticatedEdgeUser["role"] = "user";
    const roleRes = await fetch(
      `${supaUrl}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(data.id)}&select=role`,
      {
        method: "GET",
        headers: {
          apikey: supaPubKey,
          Authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(5000),
      }
    );
    if (roleRes.ok) {
      const rows = (await roleRes.json()) as Array<{ role?: string }>;
      const r = rows[0]?.role;
      if (r === "admin" || r === "coach") role = r;
    }

    // Enforce admin-only generative AI restriction when enabled (default: true).
    if (isAdminOnlyAiEnabled(env) && role !== "admin") {
      return {
        ok: false,
        status: 403,
        code: "ADMIN_REQUIRED",
        error: "Online generative AI is currently restricted to administrators. Offline coaching remains available.",
      };
    }

    return { ok: true, user: { id: data.id, emailVerified: true, role, accessToken: token } };
  } catch {
    return {
      ok: false,
      status: 503,
      code: "AUTH_UNAVAILABLE",
      error: "Unable to verify session right now. Falling back to offline coaching.",
    };
  }
}

export interface QuotaLease {
  allowed: true;
  atomicSource: "supabase-rpc" | "isolate-fallback";
  release: () => Promise<void> | void;
  remainingUserDaily: number;
  remainingGlobalDaily: number;
}

export interface QuotaDenial {
  allowed: false;
  status: 401 | 403 | 429 | 503;
  code: string;
  error: string;
  retryAfter: number;
}

export function checkIpBurstLimit(ip: string, ipRpm: number, now = Date.now()): QuotaDenial | null {
  const cutoff = now - 60_000;
  const recentIp = (ipMinuteBuckets.get(ip) || []).filter((t) => t > cutoff);
  if (recentIp.length >= ipRpm) {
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
  recentIp.push(now);
  ipMinuteBuckets.set(ip, recentIp);
  return null;
}

/**
 * Acquires a globally atomic quota & concurrency lease via transactional Supabase
 * PostgreSQL RPC `acquire_ai_quota_lease` when an authenticated token is supplied.
 */
export async function acquireAtomicSupabaseQuotaLease(
  env: PagesEnv,
  accessToken: string,
  ip: string,
  limits: QuotaLimits = DEFAULT_COACH_QUOTAS
): Promise<QuotaLease | QuotaDenial> {
  const ipBlocked = checkIpBurstLimit(ip, limits.ipRpm);
  if (ipBlocked) return ipBlocked;

  const supaUrl = String(env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const supaPubKey = String(env.SUPABASE_PUBLISHABLE_KEY || "").trim();
  if (!supaUrl || !supaPubKey) {
    return {
      allowed: false,
      status: 503,
      code: "ATOMIC_QUOTA_UNAVAILABLE",
      error: "Global atomic quota service is not configured. Using offline coaching.",
      retryAfter: 60,
    };
  }

  try {
    const res = await fetch(`${supaUrl}/rest/v1/rpc/acquire_ai_quota_lease`, {
      method: "POST",
      headers: {
        apikey: supaPubKey,
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_user_hourly_limit: limits.userHourly,
        p_user_daily_limit: limits.userDaily,
        p_global_daily_limit: limits.globalDaily,
        p_max_global_inflight: limits.maxGlobalInFlight,
        p_lease_seconds: 25,
        p_require_admin: isAdminOnlyAiEnabled(env),
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      return {
        allowed: false,
        status: 503,
        code: "ATOMIC_QUOTA_UNAVAILABLE",
        error: "Transactional quota check unavailable. Run migration 002_atomic_ai_quota.sql.",
        retryAfter: 60,
      };
    }

    const out = (await res.json()) as {
      allowed?: boolean;
      status?: 401 | 403 | 429 | 503;
      code?: string;
      error?: string;
      retryAfter?: number;
      leaseId?: string;
      remainingUserDaily?: number;
      remainingGlobalDaily?: number;
    };

    if (!out.allowed || !out.leaseId) {
      return {
        allowed: false,
        status: out.status ?? 429,
        code: out.code ?? "QUOTA_EXCEEDED",
        error: out.error ?? "AI coaching quota limit reached.",
        retryAfter: out.retryAfter ?? 60,
      };
    }

    const leaseId = out.leaseId;
    let released = false;
    return {
      allowed: true,
      atomicSource: "supabase-rpc",
      remainingUserDaily: Number(out.remainingUserDaily ?? 0),
      remainingGlobalDaily: Number(out.remainingGlobalDaily ?? 0),
      release: async () => {
        if (released) return;
        released = true;
        try {
          await fetch(`${supaUrl}/rest/v1/rpc/release_ai_quota_lease`, {
            method: "POST",
            headers: {
              apikey: supaPubKey,
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ p_lease_id: leaseId }),
            signal: AbortSignal.timeout(4000),
          });
        } catch {
          // Lease auto-expires safely in PostgreSQL after p_lease_seconds.
        }
      },
    };
  } catch {
    return {
      allowed: false,
      status: 503,
      code: "ATOMIC_QUOTA_UNAVAILABLE",
      error: "Unable to reach transactional quota database. Falling back to offline coaching.",
      retryAfter: 30,
    };
  }
}

/**
 * Local/test isolate fallback (used ONLY when REQUIRE_AUTH_FOR_COACH="false" in unit tests).
 * Production ALWAYS routes through `acquireAtomicSupabaseQuotaLease`.
 */
export async function acquireCoachQuotaLease(
  env: PagesEnv,
  userId: string,
  ip: string,
  limits: QuotaLimits = DEFAULT_COACH_QUOTAS,
  now = Date.now()
): Promise<QuotaLease | QuotaDenial> {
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

  const ipBlocked = checkIpBurstLimit(ip, limits.ipRpm, now);
  if (ipBlocked) return ipBlocked;

  const iso = new Date(now).toISOString();
  const kUserHour = `quota:u:${userId}:h:${iso.slice(0, 13)}`;
  const kUserDay = `quota:u:${userId}:d:${iso.slice(0, 10)}`;
  const kGlobalDay = `quota:global:d:${iso.slice(0, 10)}`;

  const uHour = memCounters.get(kUserHour) || 0;
  const uDay = memCounters.get(kUserDay) || 0;
  const gDay = memCounters.get(kGlobalDay) || 0;

  if (uHour >= limits.userHourly) {
    return { allowed: false, status: 429, code: "USER_HOURLY_LIMIT", error: "Hourly AI coaching limit reached.", retryAfter: 1800 };
  }
  if (uDay >= limits.userDaily) {
    return { allowed: false, status: 429, code: "USER_DAILY_LIMIT", error: "Daily AI coaching limit reached.", retryAfter: 3600 };
  }
  if (gDay >= limits.globalDaily) {
    return { allowed: false, status: 429, code: "GLOBAL_DAILY_LIMIT", error: "Daily shared AI coaching budget reached.", retryAfter: 3600 };
  }

  globalInFlight++;
  userInFlight.set(userId, activeForUser + 1);
  memCounters.set(kUserHour, uHour + 1);
  memCounters.set(kUserDay, uDay + 1);
  memCounters.set(kGlobalDay, gDay + 1);
  void env;

  let released = false;
  return {
    allowed: true,
    atomicSource: "isolate-fallback",
    remainingUserDaily: Math.max(0, limits.userDaily - (uDay + 1)),
    remainingGlobalDaily: Math.max(0, limits.globalDaily - (gDay + 1)),
    release: () => {
      if (released) return;
      released = true;
      globalInFlight = Math.max(0, globalInFlight - 1);
      const cur = userInFlight.get(userId) || 1;
      if (cur <= 1) userInFlight.delete(userId);
      else userInFlight.set(userId, cur - 1);
    },
  };
}
