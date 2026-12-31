// Cloudflare Pages Function: GET /api/health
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

  const configured = Boolean(context.env.GROQ_API_KEY) && isPublicAiEnabled(context.env);
  const coachLimit = parseDailyLimit(context.env.COACH_DAILY_LIMIT, 80);
  const coachUsed = configured ? await getDailyCount(context.env, "coach") : 0;

  return jsonResponse(
    {
      status: "ok",
      service: "Vocal Chess Edge Proxy",
      configured,
      coachConfigured: configured,
      coachRemainingToday: configured ? Math.max(0, coachLimit - coachUsed) : 0,
      voskAvailable: false,
      note: "Offline Vosk runs locally only; hosted deployments use Browser Web Speech and optional Groq proxy.",
    },
    200,
    origin.originHeader,
    requestId
  );
}
