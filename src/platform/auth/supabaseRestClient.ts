// Zero-dependency Supabase GoTrue REST + PostgREST client.
// Supports modern `sb_publishable_...` keys AND legacy anon JWTs.
// SECURITY: Blocks BOTH `sb_secret_...` keys AND `service_role` JWTs!

import type { AuthResult, AuthSession, UserRole, UserSummaryRow } from "./types";

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export function isPrivilegedSupabaseKey(key: string): boolean {
  const trimmed = String(key || "").trim();
  if (!trimmed) return false;
  if (/^sb_secret_/i.test(trimmed) || /service[_-]?role/i.test(trimmed)) return true;
  const parts = trimmed.split(".");
  if (parts.length !== 3) return false;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
    if (typeof globalThis.atob !== "function") return false;
    const payload = JSON.parse(globalThis.atob(padded)) as { role?: string };
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

/** Backwards-compatible alias kept for existing v3 unit tests. */
export const isServiceRoleKey = isPrivilegedSupabaseKey;

export function isPublishableKeyFormat(key: string): boolean {
  const trimmed = String(key || "").trim();
  return /^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(trimmed) || trimmed.split(".").length === 3;
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const env =
    (typeof import.meta !== "undefined"
      ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      : undefined) || {};
  const url = String(env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anonKey = String(env.VITE_SUPABASE_ANON_KEY || "").trim();
  if (!url || !anonKey) return null;
  if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)) {
    return null;
  }
  if (isPrivilegedSupabaseKey(anonKey)) {
    throw new Error("SECURITY BLOCK: privileged/secret key must NEVER be used in frontend VITE_* config.");
  }
  if (!isPublishableKeyFormat(anonKey)) return null;
  return { url, anonKey };
}

function buildHeaders(
  config: SupabaseConfig,
  accessToken?: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  return {
    apikey: config.anonKey,
    "Content-Type": "application/json",
    // Modern sb_publishable_ keys go ONLY in `apikey`, never in `Authorization: Bearer`.
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    ...extra,
  };
}

export interface RestResponse<T> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  notMigrated?: boolean;
}

export class SupabaseRestAuthClient {
  readonly config: SupabaseConfig;

  constructor(config: SupabaseConfig) {
    if (isPrivilegedSupabaseKey(config.anonKey)) {
      throw new Error("Refusing to initialize frontend client with a privileged/secret key.");
    }
    this.config = { url: config.url.replace(/\/+$/, ""), anonKey: config.anonKey };
  }

  async checkHealth(): Promise<{ ok: boolean; version?: string; emailEnabled?: boolean; googleEnabled?: boolean }> {
    try {
      const [h, s] = await Promise.all([
        fetch(`${this.config.url}/auth/v1/health`, {
          headers: buildHeaders(this.config),
          signal: AbortSignal.timeout(5000),
        }),
        fetch(`${this.config.url}/auth/v1/settings`, {
          headers: buildHeaders(this.config),
          signal: AbortSignal.timeout(5000),
        }),
      ]);
      const hd = (await h.json().catch(() => ({}))) as { version?: string };
      const sd = (await s.json().catch(() => ({}))) as { external?: { email?: boolean; google?: boolean } };
      return {
        ok: h.ok,
        version: hd.version,
        emailEnabled: Boolean(sd?.external?.email),
        googleEnabled: Boolean(sd?.external?.google),
      };
    } catch {
      return { ok: false };
    }
  }

  async signUp(email: string, password: string, displayName: string): Promise<AuthResult> {
    try {
      const res = await fetch(`${this.config.url}/auth/v1/signup`, {
        method: "POST",
        headers: buildHeaders(this.config),
        body: JSON.stringify({ email, password, data: { display_name: displayName } }),
        signal: AbortSignal.timeout(10000),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        return { ok: false, error: String(data.error_description || data.msg || data.message || "Registration failed.") };
      }
      if (!data.access_token) {
        return {
          ok: true,
          needsEmailVerification: true,
          message: "Verification email sent. Confirm your email address before signing in.",
        };
      }
      return { ok: true, session: await this.buildSession(data) };
    } catch {
      return { ok: false, error: "Unable to reach Supabase Auth service." };
    }
  }

  async signInWithPassword(email: string, password: string): Promise<AuthResult> {
    try {
      const res = await fetch(`${this.config.url}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: buildHeaders(this.config),
        body: JSON.stringify({ email, password }),
        signal: AbortSignal.timeout(10000),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        return { ok: false, error: String(data.error_description || data.msg || "Invalid email or password.") };
      }
      return { ok: true, session: await this.buildSession(data) };
    } catch {
      return { ok: false, error: "Unable to reach Supabase Auth service." };
    }
  }

  async refreshSession(refreshToken: string): Promise<AuthResult> {
    try {
      const res = await fetch(`${this.config.url}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: buildHeaders(this.config),
        body: JSON.stringify({ refresh_token: refreshToken }),
        signal: AbortSignal.timeout(10000),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || !data.access_token) {
        return { ok: false, error: "Session expired. Please sign in again." };
      }
      return { ok: true, session: await this.buildSession(data) };
    } catch {
      return { ok: false, error: "Unable to refresh session." };
    }
  }

  async sendPasswordRecovery(email: string, redirectTo: string): Promise<AuthResult> {
    try {
      const res = await fetch(`${this.config.url}/auth/v1/recover`, {
        method: "POST",
        headers: buildHeaders(this.config),
        body: JSON.stringify({ email, redirect_to: redirectTo }),
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) return { ok: false, error: "Could not start password recovery." };
      return { ok: true, message: "If an account exists for that email, a reset link has been sent." };
    } catch {
      return { ok: false, error: "Unable to reach Supabase Auth service." };
    }
  }

  getGoogleOAuthUrl(redirectTo: string): string {
    const u = new URL(`${this.config.url}/auth/v1/authorize`);
    u.searchParams.set("provider", "google");
    u.searchParams.set("redirect_to", redirectTo);
    return u.toString();
  }

  async signOut(accessToken?: string): Promise<void> {
    if (!accessToken) return;
    try {
      await fetch(`${this.config.url}/auth/v1/logout`, {
        method: "POST",
        headers: buildHeaders(this.config, accessToken),
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      // Clear local session regardless.
    }
  }

  async restRequest<T>(
    pathWithQuery: string,
    options: { method?: "GET" | "POST" | "PATCH" | "DELETE"; accessToken?: string; body?: unknown; prefer?: string } = {}
  ): Promise<RestResponse<T>> {
    try {
      const res = await fetch(`${this.config.url}/rest/v1/${pathWithQuery}`, {
        method: options.method ?? "GET",
        headers: buildHeaders(
          this.config,
          options.accessToken,
          options.prefer ? { Prefer: options.prefer } : {}
        ),
        ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        signal: AbortSignal.timeout(8000),
      });
      const text = await res.text();
      let parsed: unknown = undefined;
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = undefined;
        }
      }
      if (!res.ok) {
        const errObj = (parsed || {}) as { code?: string; message?: string };
        return {
          ok: false,
          status: res.status,
          notMigrated: res.status === 404 && errObj.code === "PGRST205",
          error: errObj.message || `HTTP ${res.status}`,
        };
      }
      return { ok: true, status: res.status, data: parsed as T };
    } catch {
      return { ok: false, status: 0, error: "Network error reaching Supabase REST." };
    }
  }

  async fetchOwnRole(userId: string, accessToken: string): Promise<UserRole> {
    const res = await this.restRequest<Array<{ role?: string }>>(
      `user_roles?user_id=eq.${encodeURIComponent(userId)}&select=role`,
      { accessToken }
    );
    if (!res.ok || !Array.isArray(res.data)) return "user";
    const role = res.data[0]?.role;
    return role === "admin" || role === "coach" ? role : "user";
  }

  async updateDisplayName(userId: string, displayName: string, accessToken: string): Promise<RestResponse<unknown>> {
    return this.restRequest(`profiles?id=eq.${encodeURIComponent(userId)}`, {
      method: "PATCH",
      accessToken,
      body: { display_name: displayName.trim().slice(0, 80) },
      prefer: "return=minimal",
    });
  }

  async listUsersAsAdmin(accessToken: string): Promise<RestResponse<UserSummaryRow[]>> {
    const [profilesRes, rolesRes] = await Promise.all([
      this.restRequest<Array<{ id: string; display_name: string; created_at: string }>>(
        "profiles?select=id,display_name,created_at&order=created_at.desc&limit=50",
        { accessToken }
      ),
      this.restRequest<Array<{ user_id: string; role: UserRole }>>(
        "user_roles?select=user_id,role&limit=100",
        { accessToken }
      ),
    ]);
    if (!profilesRes.ok) {
      return { ok: false, status: profilesRes.status, error: profilesRes.error, notMigrated: profilesRes.notMigrated };
    }
    const roleMap = new Map((rolesRes.data || []).map((r) => [r.user_id, r.role]));
    const rows: UserSummaryRow[] = (profilesRes.data || []).map((p) => ({
      id: p.id,
      displayName: p.display_name,
      role: roleMap.get(p.id) ?? "user",
      emailVerified: true,
      createdAt: p.created_at,
      provider: "supabase",
    }));
    return { ok: true, status: 200, data: rows };
  }

  async updateRoleAsAdmin(targetUserId: string, role: UserRole, accessToken: string): Promise<RestResponse<unknown>> {
    return this.restRequest(`user_roles?user_id=eq.${encodeURIComponent(targetUserId)}`, {
      method: "PATCH",
      accessToken,
      body: { role },
      prefer: "return=minimal",
    });
  }

  private async buildSession(data: Record<string, unknown>): Promise<AuthSession> {
    const user = (data.user || {}) as Record<string, unknown>;
    const meta = (user.user_metadata || {}) as Record<string, unknown>;
    const accessToken = String(data.access_token || "");
    const userId = String(user.id || "");
    const role = userId && accessToken ? await this.fetchOwnRole(userId, accessToken) : "user";
    const expiresIn = Number(data.expires_in || 3600);
    return {
      mode: "supabase",
      accessToken,
      refreshToken: typeof data.refresh_token === "string" ? data.refresh_token : undefined,
      expiresAt: Date.now() + expiresIn * 1000,
      user: {
        id: userId,
        email: String(user.email || ""),
        displayName: String(meta.display_name || String(user.email || "Player").split("@")[0]),
        role,
        emailVerified: Boolean(user.email_confirmed_at),
        provider: "supabase",
        createdAt: String(user.created_at || new Date().toISOString()),
      },
    };
  }
}
