# Vocal Chess 2.0 — Deployment & Production Architecture Guide

This guide documents zero-cost deployment options, security controls, HTTPS microphone requirements, Stockfish GPL-3.0 obligations, and the architectural boundary between **local development** and **hosted production**.

> **Status:** Cloudflare Pages Functions adapters and `wrangler.toml` are implemented with **Option A default (`PUBLIC_AI_ENABLED = "false"`)** so zero Groq quota can be consumed on the initial static public demo. No public deployment or paid account has been created.

---

## 1. Local vs. Hosted Capabilities

| Capability | Local (`npm start`) | Hosted Production (HTTPS) |
|---|---|---|
| React UI, 4 Game Modes, Accessibility | Yes | Yes |
| Stockfish 19.0.2 Lite Single-Threaded WASM | Yes (Web Worker) | Yes (static `.wasm` + `.js`, no COOP/COEP needed) |
| Minimax Fallback Engine | Yes | Yes |
| Deterministic Agent Orchestrator & Coaching | Yes | Yes |
| Personalized Learning Profile & Practice | Yes (`localStorage`) | Yes (`localStorage`) |
| Browser Web Speech API (Chrome/Edge) | Yes (localhost) | Yes (HTTPS required for microphone) |
| Express `/api/transcribe` (Groq Whisper) | Yes (`api/server.cjs`) | Implemented in `functions/api/transcribe.ts` (disabled in Option A) |
| Express `/api/coach` (Groq LLM phrasing) | Yes (`api/server.cjs`) | Implemented in `functions/api/coach.ts` (disabled in Option A) |
| **Vosk Offline WebSocket Server (`:3002`)** | **Yes (local Python)** | **Not included in static/serverless free tier** |

### Why Vosk is local-only
Vosk runs a stateful Python WebSocket process (`voice-server/speech_server.py`) with a local acoustic model (`vosk-model-small-en-in-0.4`). Free static and serverless hosts do not keep persistent Python WebSocket daemons running with custom binary models without paid instances or cold-sleeping containers. On a hosted site, the app automatically falls back to **Browser Web Speech API** (HTTPS) and the optional **server-proxied Groq Whisper endpoint** (`/api/transcribe`).

---

## 2. Free Hosting Evaluation ($0 Expenditure)

| Platform | Static Frontend | Serverless API Proxy | Free-Tier Trade-offs | Recommendation |
|---|---|---|---|---|
| **Cloudflare Pages + Workers** | Unlimited bandwidth, global HTTPS CDN | Workers free tier (`100,000 req/day`, no cold sleep) | Worker body/CPU limits require streaming/checking upload size (`<= 5 MB`) | **Recommended primary free option** |
| **Vercel Hobby** | Fast Vite deployment, automatic HTTPS | Serverless Functions (`/api/*.js`) | `4.5 MB` request body limit (fits short voice clips), strict commercial-use limits on Hobby | Good alternative for personal portfolios |
| **GitHub Pages** | Free static hosting, HTTPS | **None** | Static only — `/api/transcribe` and `/api/coach` will not exist; relies on Stockfish WASM + Deterministic Agents + Browser Speech | Good zero-backend fallback demo |

---

## 3. Secure Serverless Adapter Blueprint (`/api/transcribe` & `/api/coach`)

Never expose `GROQ_API_KEY` through `VITE_*` variables or frontend code. Port the validation controls from [`api/server.cjs`](api/server.cjs) into two stateless functions:

### Shared Guardrails
1. **Secrets:** Store `GROQ_API_KEY` exclusively in the host's encrypted secret manager (`wrangler secret put GROQ_API_KEY` or Vercel Environment Variables).
2. **CORS:** Restrict `Access-Control-Allow-Origin` to the exact production origin (never `*` in production).
3. **Abuse Protection & Rate Limits:**
   - `/api/transcribe`: cap uploads at `4 MB`, allow only audio MIME types (`audio/webm`, `audio/ogg`, `audio/wav`, `audio/mpeg`, `audio/mp4`, `audio/flac`, `audio/aac`), verify magic-byte headers, enforce `10 RPM` per-IP sliding window + `80 RPD` daily budget, and `12 s` upstream timeout.
   - `/api/coach`: cap JSON body at `8 KB`, enforce strict task allowlist (`explain` | `classify_intent`), cap `userInput <= 300 chars` and `groundedFacts <= 12 items`, enforce `10 RPM` per-IP + `80 RPD` daily budget (staying below Groq's free `100 RPD` limit for `openai/gpt-oss-20b`), and `10 s` upstream timeout.
4. **Structured Error Responses:** Return `{ ok: false, error: "..." }` with HTTP `400`/`413`/`429`/`503`. Never echo stack traces, env vars, or upstream secret headers.
5. **Graceful Client Fallback:** When `/api/coach` or `/api/transcribe` returns `429` or `503` (or is absent on GitHub Pages), the frontend automatically continues with deterministic agents, Stockfish WASM, and Browser Speech.

### Minimal Cloudflare Worker Sketch (`functions/api/coach.ts` or Worker route)
```ts
// Conceptual adapter — deploy only after approval and setting secret GROQ_API_KEY.
export async function onRequestPost(context: { request: Request; env: { GROQ_API_KEY?: string } }) {
  const apiKey = context.env.GROQ_API_KEY;
  if (!apiKey) {
    return Response.json({ ok: false, error: "AI coach not configured." }, { status: 503 });
  }
  const contentLength = Number(context.request.headers.get("content-length") || "0");
  if (contentLength > 16 * 1024) {
    return Response.json({ ok: false, error: "Payload too large." }, { status: 413 });
  }
  // Port exact schema validation, prompt-injection stripping, and output checks from api/server.cjs.
  // Call https://api.groq.com/openai/v1/chat/completions with model "openai/gpt-oss-20b".
  // Return HTTP 503/429 cleanly so frontend falls back to deterministic coaching.
  return Response.json({ ok: false, error: "Adapter blueprint only." }, { status: 501 });
}
```

---

## 4. Stockfish WASM & GPL-3.0 Compliance in Production

Vocal Chess pins `stockfish@19.0.2` (Lite Single-Threaded WASM, `GPL-3.0`).

1. **Build Assets:** `npm run build` runs `scripts/copy-stockfish.cjs` automatically, placing:
   - `dist/stockfish/stockfish-19-lite-single.js`
   - `dist/stockfish/stockfish-19-lite-single.wasm`
   - `dist/stockfish/Copying.txt` (GPL-3.0 license text)
2. **MIME Type:** Ensure your host serves `.wasm` with `Content-Type: application/wasm`. Cloudflare Pages, Vercel, and GitHub Pages do this automatically.
3. **Cross-Origin Isolation:** Because we use the **single-threaded** build, no `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy` headers are required.
4. **Corresponding Source Distribution:** Keep `THIRD_PARTY_NOTICES.md` and `dist/stockfish/Copying.txt` publicly accessible in the deployed bundle and repository, with attribution and links to the exact unmodified `stockfish@19.0.2` source release. Do **not** strip license files during deployment.

---

## 5. HTTPS Microphone Checklist

Browsers block `navigator.mediaDevices.getUserMedia` and `SpeechRecognition` on non-localhost HTTP origins. Before announcing a live deployment:
- Verify the production URL uses valid HTTPS.
- Verify microphone permission prompt fires cleanly on user click or `Ctrl+M`.
- Test built-in laptop speakers/microphone with TTS narration to confirm echo cancellation and cooldown work in real hardware (not yet verified automatically).
- Confirm `dist/` contains zero `.env` values or `gsk_` strings before uploading.
