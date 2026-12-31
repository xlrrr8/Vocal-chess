// Shared security, validation, CORS, and budget utilities for Cloudflare Pages Functions.
// Zero external dependencies; matches the hardened contracts of api/server.cjs.

export interface PagesEnv {
  GROQ_API_KEY?: string;
  GROQ_CHAT_MODEL?: string;
  GROQ_WHISPER_MODEL?: string;
  COACH_DAILY_LIMIT?: string;
  TRANSCRIBE_DAILY_LIMIT?: string;
  ALLOWED_ORIGINS?: string;
  PUBLIC_AI_ENABLED?: string;
  SUPABASE_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  REQUIRE_AUTH_FOR_COACH?: string;
  ADMIN_ONLY_AI?: string;
  USAGE_KV?: {
    get: (key: string) => Promise<string | null>;
    put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
  };
}

export interface PagesContext<E = PagesEnv> {
  request: Request;
  env: E;
}

export const MAX_COACH_BODY_BYTES = 8 * 1024; // 8 KB
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // 4 MB (safe under free-tier limits)
export const RATE_LIMIT_WINDOW_MS = 60_000;
export const COACH_RPM_LIMIT = 10;
export const TRANSCRIBE_RPM_LIMIT = 10;

export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/flac",
  "audio/x-flac",
]);

const DEFAULT_CHAT_MODEL = "openai/gpt-oss-20b";
const DEFAULT_WHISPER_MODEL = "whisper-large-v3-turbo";

// Per-isolate sliding window and daily budget counters (augmented by optional KV).
const ipBuckets = new Map<string, number[]>();
const dayCounts = new Map<string, number>();

export function getChatModel(env: PagesEnv): string {
  const candidate = String(env.GROQ_CHAT_MODEL || "").trim();
  if (candidate && /^[a-zA-Z0-9._/-]+$/.test(candidate)) return candidate;
  return DEFAULT_CHAT_MODEL;
}

export function getWhisperModel(env: PagesEnv): string {
  const candidate = String(env.GROQ_WHISPER_MODEL || "").trim();
  if (candidate && /^[a-zA-Z0-9._/-]+$/.test(candidate)) return candidate;
  return DEFAULT_WHISPER_MODEL;
}

export function parseDailyLimit(raw: string | undefined, fallback = 80): number {
  const parsed = Number.parseInt(String(raw || ""), 10);
  if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 1000) return parsed;
  return fallback;
}

export function isPublicAiEnabled(env: PagesEnv): boolean {
  return String(env.PUBLIC_AI_ENABLED ?? "true").toLowerCase() !== "false";
}

export function resolveAllowedOrigin(request: Request, env: PagesEnv): {
  allowed: boolean;
  originHeader: string | null;
} {
  const origin = request.headers.get("Origin");
  if (!origin) return { allowed: true, originHeader: null };

  const reqOrigin = new URL(request.url).origin;
  const configured = String(env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  if (origin === reqOrigin || configured.includes(origin)) {
    return { allowed: true, originHeader: origin };
  }
  return { allowed: false, originHeader: null };
}

export function buildSecurityHeaders(originHeader: string | null, requestId: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Request-Id": requestId,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  if (originHeader) {
    headers["Access-Control-Allow-Origin"] = originHeader;
    headers["Vary"] = "Origin";
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization";
  }
  return headers;
}

export function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  originHeader: string | null,
  requestId: string,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...buildSecurityHeaders(originHeader, requestId), ...extraHeaders },
  });
}

export function getClientIp(request: Request): string {
  return (
    request.headers.get("CF-Connecting-IP") ||
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export function checkIpRateLimit(
  bucketPrefix: string,
  ip: string,
  maxPerMinute: number,
  now = Date.now()
): { allowed: boolean; retryAfter: number } {
  const key = `${bucketPrefix}:${ip}`;
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const recent = (ipBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (recent.length >= maxPerMinute) {
    const retryAfter = Math.max(1, Math.ceil((recent[0] + RATE_LIMIT_WINDOW_MS - now) / 1000));
    ipBuckets.set(key, recent);
    return { allowed: false, retryAfter };
  }
  recent.push(now);
  ipBuckets.set(key, recent);
  return { allowed: true, retryAfter: 0 };
}

function getUtcDayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export async function getDailyCount(env: PagesEnv, scope: string): Promise<number> {
  const key = `budget:${scope}:${getUtcDayKey()}`;
  if (env.USAGE_KV) {
    try {
      const val = await env.USAGE_KV.get(key);
      return val ? Math.max(0, Number.parseInt(val, 10) || 0) : 0;
    } catch {
      // Fall back to isolate-local count.
    }
  }
  return dayCounts.get(key) || 0;
}

export async function incrementDailyCount(env: PagesEnv, scope: string): Promise<number> {
  const key = `budget:${scope}:${getUtcDayKey()}`;
  const next = (await getDailyCount(env, scope)) + 1;
  dayCounts.set(key, next);
  if (env.USAGE_KV) {
    try {
      await env.USAGE_KV.put(key, String(next), { expirationTtl: 90_000 });
    } catch {
      // Keep isolate-local count.
    }
  }
  return next;
}

export function sanitizeCoachText(raw: unknown, maxLen: number): string {
  return String(raw || "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\bgsk_[A-Za-z0-9_-]{8,}/g, "[redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function isCoachOutputSafe(text: string): boolean {
  if (typeof text !== "string" || !text.trim()) return false;
  return !/```|<script\b|\bprocess\.env\b|\bGROQ_API_KEY\b|\bGEMINI_API_KEY\b|\bgsk_[A-Za-z0-9_-]{8,}/i.test(text);
}

export function detectAudioFormat(bytes: Uint8Array): { ext: string; mime: string } | null {
  if (bytes.length < 12) return null;
  const ascii = (start: number, end: number) =>
    String.fromCharCode(...bytes.slice(start, end));

  // WebM / EBML
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { ext: "webm", mime: "audio/webm" };
  }
  // Ogg
  if (ascii(0, 4) === "OggS") return { ext: "ogg", mime: "audio/ogg" };
  // WAV
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return { ext: "wav", mime: "audio/wav" };
  // FLAC
  if (ascii(0, 4) === "fLaC") return { ext: "flac", mime: "audio/flac" };
  // MP4 / M4A
  if (ascii(4, 8) === "ftyp") return { ext: "m4a", mime: "audio/mp4" };
  // MP3 (ID3 or frame sync)
  if (ascii(0, 3) === "ID3" || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) {
    return { ext: "mp3", mime: "audio/mpeg" };
  }
  return null;
}

export function getRetrySeconds(headerValue: string | null): number {
  if (headerValue) {
    const seconds = Number(headerValue);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(3600, Math.max(1, Math.ceil(seconds)));
    }
    const date = Date.parse(headerValue);
    if (Number.isFinite(date)) {
      return Math.min(3600, Math.max(1, Math.ceil((date - Date.now()) / 1000)));
    }
  }
  return 60;
}

export function handleOptions(context: PagesContext): Response {
  const requestId = crypto.randomUUID();
  const origin = resolveAllowedOrigin(context.request, context.env);
  if (!origin.allowed) {
    return jsonResponse({ error: "Origin is not allowed", code: "FORBIDDEN_ORIGIN", requestId }, 403, null, requestId);
  }
  return new Response(null, { status: 204, headers: buildSecurityHeaders(origin.originHeader, requestId) });
}
