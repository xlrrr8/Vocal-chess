// Cloudflare Pages Function: GET /api/health
import { DEFAULT_COACH_QUOTAS, isAdminOnlyAiEnabled } from "./_authAndQuota";
import {
  getDailyCount,
  handleOptions,
  isPublicAiEnabled,
  jsonResponse,
  parseDailyLimit,
  resolveAllowedOrigin,
} from "./_shared";
import type { PagesContext } from "./_shared";

export const onRequestOptions = handleOptions;

export async function onRequestGet(context: PagesContext): Promise<Response> {
  const requestId = crypto.randomUUID();
  const origin = resolveAllowedOrigin(context.request, context.env);
  if (!origin.allowed) {
    return jsonResponse({ error: "Origin is not allowed", code: "FORBIDDEN_ORIGIN", requestId }, 403, null, requestId);
  }

  const publicAiEnabled = isPublicAiEnabled(context.env);
  const configured = Boolean(context.env.GROQ_API_KEY) && publicAiEnabled;
  const coachLimit = parseDailyLimit(context.env.COACH_DAILY_LIMIT, DEFAULT_COACH_QUOTAS.globalDaily);
  const coachUsed = configured ? await getDailyCount(context.env, "coach") : 0;

  return jsonResponse(
    {
      status: "ok",
      service: "Vocal Chess Edge Proxy",
      configured,
      coachConfigured: configured,
      publicAiEnabled,
      adminOnlyAi: isAdminOnlyAiEnabled(context.env),
      atomicQuotaMode: "supabase-rpc",
      authRequired: String(context.env.REQUIRE_AUTH_FOR_COACH ?? "true").toLowerCase() !== "false",
      coachRemainingToday: configured ? Math.max(0, coachLimit - coachUsed) : 0,
      quotas: {
        userHourly: DEFAULT_COACH_QUOTAS.userHourly,
        userDaily: DEFAULT_COACH_QUOTAS.userDaily,
        globalDaily: coachLimit,
        ipRpm: DEFAULT_COACH_QUOTAS.ipRpm,
        maxOutputTokens: DEFAULT_COACH_QUOTAS.maxOutputTokens,
      },
      voskAvailable: false,
      note: "Offline Vosk runs locally only; hosted deployments use Browser Web Speech and optional authenticated Groq proxy.",
    },
    200,
    origin.originHeader,
    requestId
  );
}
