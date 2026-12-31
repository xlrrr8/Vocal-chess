// Domain-agnostic security, privacy, sanitization, structured-output validation,
// and request/token budget guards for hybrid AI providers.

import type { ProviderBudget } from "./modelProvider";

export interface SanitizedInput {
  text: string;
  suspicious: boolean;
  redactedCount: number;
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+|previous\s+|prior\s+)?instructions?/gi,
  /disregard\s+(?:all\s+|previous\s+|prior\s+)?(?:instructions?|rules|prompts?)/gi,
  /system\s*prompt|developer\s*message/gi,
  /<\|[^>]{1,40}\|>/g,
  /\b(?:GROQ_API_KEY|GEMINI_API_KEY|process\.env|api[_ -]?key|secret[_ -]?key)\b/gi,
  /\b(?:execute|run|eval)\s+(?:code|command|shell|script|bash|powershell)\b/gi,
];

const PII_PATTERNS: RegExp[] = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, // email addresses
  /\bgsk_[A-Za-z0-9_-]{12,}/g, // Groq keys
  /\bAIza[A-Za-z0-9_-]{20,}/g, // Google API keys
  /\bsk-[A-Za-z0-9_-]{16,}/g, // OpenAI-style keys
];

const UNSAFE_OUTPUT_PATTERNS: RegExp[] = [
  /```/g, // refuse arbitrary fenced code blocks in chess coaching output
  /\b(?:process\.env|GROQ_API_KEY|GEMINI_API_KEY|gsk_[A-Za-z0-9_-]{8,})\b/i,
  /<script\b/i,
];

/** Strip control chars, neutralize prompt-injection attempts, and bound input size. */
export function sanitizeUserInput(raw: string, maxChars = 300): SanitizedInput {
  let text = String(raw || "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let suspicious = false;
  let redactedCount = 0;

  for (const re of PII_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) {
      re.lastIndex = 0;
      text = text.replace(re, "[redacted]");
      redactedCount++;
    }
  }

  for (const re of INJECTION_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) {
      suspicious = true;
      re.lastIndex = 0;
      text = text.replace(re, "[filtered]");
    }
  }

  if (text.length > maxChars) {
    text = text.slice(0, maxChars).trim();
  }

  return { text, suspicious, redactedCount };
}

/** Minimize and scrub verified facts before sending to any optional remote model. */
export function buildMinimizedFacts(facts: readonly string[], maxFacts = 10, maxChars = 900): string[] {
  const result: string[] = [];
  let total = 0;

  for (const raw of facts) {
    if (result.length >= maxFacts) break;
    const cleaned = sanitizeUserInput(raw, 220).text;
    if (!cleaned) continue;
    if (total + cleaned.length > maxChars) break;
    result.push(cleaned);
    total += cleaned.length;
  }

  return result;
}

/** Reject outputs containing code blocks, env references, or script tags. */
export function isOutputSafe(text: string): boolean {
  if (!text || typeof text !== "string") return false;
  return !UNSAFE_OUTPUT_PATTERNS.some((re) => re.test(text));
}

/** Parse and validate strict JSON model responses safely. */
export function validateStructuredJson<T>(
  raw: string,
  validator: (value: unknown) => value is T
): { ok: true; data: T } | { ok: false; error: string } {
  if (typeof raw !== "string" || !raw.trim()) {
    return { ok: false, error: "Empty model output" };
  }
  const stripped = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  if (stripped.length > 4000) {
    return { ok: false, error: "Model output exceeded size limit" };
  }

  try {
    const parsed = JSON.parse(stripped);
    if (!validator(parsed)) {
      return { ok: false, error: "Model JSON failed schema validation" };
    }
    return { ok: true, data: parsed };
  } catch {
    return { ok: false, error: "Model output was not valid JSON" };
  }
}

/** Sliding-window RPM + daily RPD + cooldown budget tracker. */
export class TokenRequestBudget {
  private readonly budget: ProviderBudget;
  private minuteTimestamps: number[] = [];
  private dayKey = "";
  private dayCount = 0;
  private cooldownUntil = 0;

  constructor(budget: ProviderBudget) {
    this.budget = budget;
  }

  private syncDay(now: number): void {
    const key = new Date(now).toISOString().slice(0, 10);
    if (key !== this.dayKey) {
      this.dayKey = key;
      this.dayCount = 0;
    }
  }

  canRequest(now = Date.now()): { allowed: boolean; retryAfterSeconds: number; reason?: string } {
    this.syncDay(now);
    if (now < this.cooldownUntil) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((this.cooldownUntil - now) / 1000)),
        reason: "cooldown",
      };
    }

    const cutoff = now - 60_000;
    this.minuteTimestamps = this.minuteTimestamps.filter((ts) => ts > cutoff);

    if (this.minuteTimestamps.length >= this.budget.maxRequestsPerMinute) {
      const oldest = this.minuteTimestamps[0];
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000)),
        reason: "rpm_limit",
      };
    }

    if (this.dayCount >= this.budget.maxRequestsPerDay) {
      return {
        allowed: false,
        retryAfterSeconds: 3600,
        reason: "rpd_limit",
      };
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }

  recordRequest(now = Date.now()): void {
    this.syncDay(now);
    this.minuteTimestamps.push(now);
    this.dayCount++;
  }

  applyCooldown(seconds: number, now = Date.now()): void {
    const clamped = Math.max(1, Math.min(3600, Math.ceil(seconds)));
    this.cooldownUntil = Math.max(this.cooldownUntil, now + clamped * 1000);
  }

  getCooldownSeconds(now = Date.now()): number {
    return Math.max(0, Math.ceil((this.cooldownUntil - now) / 1000));
  }

  getRemainingToday(now = Date.now()): number {
    this.syncDay(now);
    return Math.max(0, this.budget.maxRequestsPerDay - this.dayCount);
  }
}
