# Authenticated Groq Integration — Per-User & Global Free-Quota Evaluation

**Status:** Design only — **`PUBLIC_AI_ENABLED = "false"` remains active** on Cloudflare Pages (`vocal-chess.pages.dev` and `vocal-chess-v3.vocal-chess.pages.dev`) until separately verified and approved.

---

## 1. Free-Tier Reality Check (`openai/gpt-oss-20b`)

- Groq Free Plan limits are **organization-wide** (shared across all users):
  - `10 RPM` (requests per minute)
  - `100 RPD` (requests per day)
  - `8,000 TPM` / `200,000 TPD`
- Therefore, **unauthenticated** public access would allow a single visitor to exhaust the entire day's quota in seconds.

---

## 2. Recommended Secure Gate Architecture (Zero Expenditure)

When approved to enable online AI narration for registered users:

1. **Require Verified Supabase JWT:**
   - Client sends `Authorization: Bearer <supabase_access_token>` to `POST /api/coach`.
   - Cloudflare Pages Function verifies the JWT signature (or calls `GET {SUPABASE_URL}/auth/v1/user` with `apikey: {SUPABASE_PUBLISHABLE_KEY}`) and rejects unauthenticated or unverified-email callers with `HTTP 401`.
2. **Enforce Strict Dual Quotas (Cloudflare KV `USAGE_KV`):**
   - **Per-user cap:** `5` requests/hour and `10` requests/day per `user.id` (`quota:user:{uid}:{YYYY-MM-DD}`).
   - **Global cap:** `80` requests/day across all users (`quota:global:{YYYY-MM-DD}`), reserving `20 RPD` safety buffer beneath Groq's `100 RPD` cap.
   - **Per-IP burst cap:** `3 RPM` per IP to defend against compromised tokens or credential stuffing.
3. **Server-Side Secret Only:**
   - Store `GROQ_API_KEY` exclusively in Cloudflare encrypted secrets (`npx wrangler pages secret put GROQ_API_KEY`). Never expose it via `VITE_*` or frontend bundles.
4. **Input & Output Guardrails (Already Implemented):**
   - `8 KB` JSON cap, task allowlist (`explain` | `classify_intent`), PII/key scrubbing, `max_tokens: 220`, strict JSON output, `isCoachOutputSafe()`, and `ChessFactVerifier` rejecting unsupported SAN moves.
5. **Deterministic Fallback Always Available:**
   - Whenever quota is exhausted (`429`), AI is disabled (`503`), or verification fails, `HybridModelService` transparently returns the enriched deterministic `chess.js` + Stockfish explanation.

---

## 3. Go/No-Go Checklist Before Enabling `PUBLIC_AI_ENABLED = "true"`

- [ ] Supabase SQL migration executed and verified with real confirmed user accounts.
- [ ] Cloudflare KV namespace bound as `USAGE_KV` (free tier: `100,000` reads / `1,000` writes per day).
- [ ] Server-side JWT verification added to `functions/api/coach.ts`.
- [ ] Hard per-user (`10 RPD`) and global (`80 RPD`) counters tested with `429` exhaustion assertions.
- [ ] Explicit user approval granted to enable public Groq AI.
