// Cloudflare Pages Function: POST /api/transcribe
// Secure, rate-limited Groq Whisper audio proxy matching api/server.cjs.
import {
  ALLOWED_AUDIO_MIME_TYPES,
  MAX_AUDIO_BYTES,
  TRANSCRIBE_RPM_LIMIT,
  checkIpRateLimit,
  detectAudioFormat,
  getClientIp,
  getDailyCount,
  getRetrySeconds,
  getWhisperModel,
  handleOptions,
  incrementDailyCount,
  isPublicAiEnabled,
  jsonResponse,
  parseDailyLimit,
  resolveAllowedOrigin,
} from "./_shared";
import type { PagesContext } from "./_shared";

export const onRequestOptions = handleOptions;

export async function onRequestPost(context: PagesContext): Promise<Response> {
  const requestId = crypto.randomUUID();
  const origin = resolveAllowedOrigin(context.request, context.env);
  if (!origin.allowed) {
    return jsonResponse({ error: "Origin is not allowed", code: "FORBIDDEN_ORIGIN", requestId }, 403, null, requestId);
  }

  const apiKey = context.env.GROQ_API_KEY;
  if (!apiKey || !isPublicAiEnabled(context.env)) {
    return jsonResponse(
      { error: "Cloud speech transcription is disabled. Use Browser Speech or local Vosk.", code: "CONFIG_ERROR", requestId },
      503,
      origin.originHeader,
      requestId
    );
  }

  const ip = getClientIp(context.request);
  const rate = checkIpRateLimit("transcribe", ip, TRANSCRIBE_RPM_LIMIT);
  if (!rate.allowed) {
    return jsonResponse(
      { error: "Too many voice requests. Please slow down.", code: "RATE_LIMIT", retryAfter: rate.retryAfter, requestId },
      429,
      origin.originHeader,
      requestId,
      { "Retry-After": String(rate.retryAfter) }
    );
  }

  const dailyLimit = parseDailyLimit(context.env.TRANSCRIBE_DAILY_LIMIT, 80);
  const usedToday = await getDailyCount(context.env, "transcribe");
  if (usedToday >= dailyLimit) {
    return jsonResponse(
      { error: "Daily voice transcription budget reached.", code: "DAILY_BUDGET", retryAfter: 3600, requestId },
      429,
      origin.originHeader,
      requestId,
      { "Retry-After": "3600" }
    );
  }

  const contentLength = Number(context.request.headers.get("Content-Length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_AUDIO_BYTES + 64 * 1024) {
    return jsonResponse(
      { error: "Audio upload exceeds maximum allowed size (4 MB).", code: "PAYLOAD_TOO_LARGE", requestId },
      413,
      origin.originHeader,
      requestId
    );
  }

  let file: File | null = null;
  try {
    const form = await context.request.formData();
    const candidate = form.get("file");
    if (candidate && typeof candidate === "object" && "arrayBuffer" in candidate) {
      file = candidate as File;
    }
  } catch {
    return jsonResponse({ error: "Invalid multipart audio upload.", code: "INVALID_AUDIO", requestId }, 400, origin.originHeader, requestId);
  }

  if (!file || !file.size) {
    return jsonResponse({ error: "No audio file received.", code: "INVALID_AUDIO", requestId }, 400, origin.originHeader, requestId);
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return jsonResponse(
      { error: "Audio upload exceeds maximum allowed size (4 MB).", code: "PAYLOAD_TOO_LARGE", requestId },
      413,
      origin.originHeader,
      requestId
    );
  }

  const declaredMime = String(file.type || "").split(";")[0].trim().toLowerCase();
  if (declaredMime && !ALLOWED_AUDIO_MIME_TYPES.has(declaredMime)) {
    return jsonResponse({ error: "Unsupported audio format.", code: "INVALID_AUDIO_TYPE", requestId }, 400, origin.originHeader, requestId);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectAudioFormat(bytes);
  if (!detected) {
    return jsonResponse(
      { error: "Uploaded file is not a supported audio recording.", code: "INVALID_AUDIO_TYPE", requestId },
      400,
      origin.originHeader,
      requestId
    );
  }

  const outForm = new FormData();
  outForm.append("file", new Blob([bytes], { type: detected.mime }), `audio.${detected.ext}`);
  outForm.append("model", getWhisperModel(context.env));
  outForm.append("language", "en");
  outForm.append(
    "prompt",
    "English chess commands and natural conversation. Pawn, knight, bishop, rook, queen, king. Chess coordinates a1 to h8. Move pawn to e4, knight from g1 to f3, bishop takes c4, castle kingside, undo, new game, read moves and history."
  );

  await incrementDailyCount(context.env, "transcribe");

  try {
    const upstream = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: outForm,
      signal: AbortSignal.timeout(12_000),
    });

    if (upstream.status === 429) {
      const retryAfter = getRetrySeconds(upstream.headers.get("retry-after"));
      return jsonResponse(
        { error: "Voice service is temporarily rate limited.", code: "RATE_LIMIT", retryAfter, requestId },
        429,
        origin.originHeader,
        requestId,
        { "Retry-After": String(retryAfter) }
      );
    }

    if (!upstream.ok) {
      return jsonResponse({ error: "Voice transcription failed.", code: "UPSTREAM_ERROR", requestId }, 502, origin.originHeader, requestId);
    }

    const data = (await upstream.json()) as { text?: string };
    return jsonResponse({ text: String(data?.text || "").trim(), requestId }, 200, origin.originHeader, requestId);
  } catch (error) {
    const timedOut = (error as Error)?.name === "TimeoutError" || (error as Error)?.name === "AbortError";
    return jsonResponse(
      { error: timedOut ? "Voice transcription timed out." : "Unable to reach transcription service.", code: timedOut ? "TIMEOUT" : "NETWORK_ERROR", requestId },
      timedOut ? 504 : 502,
      origin.originHeader,
      requestId
    );
  }
}
