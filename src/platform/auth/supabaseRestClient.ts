// Zero-dependency Supabase GoTrue REST + PostgREST client.
// SECURITY: Accepts ONLY public anon/publishable keys — rejects service_role JWTs!

import type { AuthResult, AuthSession, UserRole } from "./types";

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

/** Rejects any key whose decoded JWT payload contains role="service_role". */
export function isServiceRoleKey(key: string): boolean {
  const trimmed = String(key || "").trim();
  if (/service[_-]?role/i.test(trimmed)) return true;
  const parts = trimmed.split(".");
  if (parts.length !== 3) return false;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, "=");
    if (typeof globalThis.atob !== "function") return false;
    const decoded = globalThis.atob(padded);
    const payload = JSON.parse(decoded) as { role?: string };
    return payload.role === "service_role";
  } catch {
    return false;
  }
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const env = (typeof import.meta !== "undefined" ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env : undefined) || {};
  const url = String(env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anonKey = String(env.VITE_SUPABASE_ANON_KEY || "").trim();
  if (!url || !anonKey) return null;
  if (!/^https:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(url)) {
    return null;
  }
  if (isServiceRoleKey(anonKey)) {
    throw new Error("SECURITY BLOCK: service_role key must NEVER be used in frontend VITE_* config.");
  }
  return { url, anonKey };
}

function buildHeaders(config: SupabaseConfig, accessToken?: string): Record<string, string> {
  return {
    apikey: config.anonKey,
    "Content-Type": "application/json",
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
  };
}

export class SupabaseRestAuthClient {
  private readonly config: SupabaseConfig;

  constructor(config: SupabaseConfig) {
    if (isServiceRoleKey(config.anonKey)) {
      throw new Error("Refusing to initialize frontend client with service_role key.");
    }
    this.config = { url: config.url.replace(/\/+$/, ""), anonKey: config.anonKey };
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
        return { ok: false, error: String(data.error_description || data.msg || "Registration failed.") };
      }
      if (!data.access_token) {
        return {
          ok: true,
          needsEmailVerification: true,
          message: "Verification email sent. Confirm your email before signing in.",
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
        return { ok: false, error: String(data.error_description || data.msg || "Invalid credentials.") };
      }
      return { ok: true, session: await this.buildSession(data) };
    } catch {
      return { ok: false, error: "Unable to reach Supabase Auth service." };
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

  async fetchOwnRole(userId: string, accessToken: string): Promise<UserRole> {
    try {
      const url = `${this.config.url}/rest/v1/user_roles?user_id=eq.${encodeURIComponent(userId)}&select=role`;
      const res = await fetch(url, {
        headers: buildHeaders(this.config, accessToken),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return "user";
      const rows = (await res.json()) as Array<{ role?: string }>;
      const role = rows[0]?.role;
      return role === "admin" || role === "coach" ? role : "user";
    } catch {
      return "user";
    }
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
