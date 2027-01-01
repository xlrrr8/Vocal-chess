# Vocal Chess 3.0 — Production Release & Rollback Plan

**Current Verified Branch:** `vocal-chess-v3`  
**Live V3 Preview:** https://vocal-chess-v3.vocal-chess.pages.dev *(snapshot: `https://a36f586c.vocal-chess.pages.dev`)*  
**Live V2 Production (`main`):** https://vocal-chess.pages.dev *(untouched, `0` secrets, `PUBLIC_AI_ENABLED="false"`)*  
**Total Expenditure:** **₹0**

---

## 1. Release Readiness Summary (`147 / 147` Verified Checks)

| Gate | Status | Evidence |
|---|---|---|
| TypeScript & Vite Production Build | **PASS** | `tsc --noEmit` (0 errors), `vite build` (`100` modules) |
| Node Unit, Security, Quota & Integration Suites | **PASS** | **108 / 108** across 13 suites |
| Supabase Auth & RLS Contract Tests | **PASS** | **5 / 5** (`npm run test:supabase`) |
| Playwright Chromium E2E (Desktop + `390×844` Mobile) | **PASS** | **8 / 8** (Stockfish 19 WASM, 4 modes, Assistant, History, PWA PNG icons, accessibility) |
| Live Two-Account Supabase Security Suite | **PASS** | **23 / 23** (`002` + `003` migrations live: anon `401`/`404`, auth `403`, override bypass `404`, non-admin `ADMIN_REQUIRED`, self-escalation blocked, cross-account isolation, admin lease/concurrency/`USER_BUSY`/release/summary) |
| Live V3 Preview Secret Isolation | **PASS** | Cloudflare API `PATCH` moved all 3 secrets exclusively to `preview.env_vars` (`secret_text`); `wrangler pages secret list` confirms **0 secrets in Production**; guest `401 AUTH_REQUIRED`; fake token `401 INVALID_TOKEN`; V2 Prod `503` |
| Live 3-Request Groq Smoke Test (`openai/gpt-oss-20b`) | **PASS** | `[1/3]` `e4` explanation `HTTP 200`; `[2/3]` prompt injection `HTTP 502` (`leakedKeyPattern=false`, silent deterministic fallback verified in `hybridIntelligence.ts`); `[3/3]` intent classification `HTTP 200` (`king_safety`) |

---

## 2. Groq Free-Tier & Organization-Wide Limit Review

- **Model:** `openai/gpt-oss-20b` (Groq Free Tier, no billing enabled).
- **Published Free-Tier Caps (Organization-Wide across ALL projects/keys):**
  - `10 RPM` (Requests / Minute)
  - `100 RPD` (Requests / Day)
  - `8,000 TPM` (Tokens / Minute)
  - `200,000 TPD` (Tokens / Day)
- **Vocal Chess Enforced Caps (Server-Only `public.ai_quota_policy` + Edge Guard):**
  - `3 RPM` per IP
  - `5 / hour` per admin user
  - `10 / day` per admin user
  - `80 / day` global (`20 RPD` safety headroom below `100 RPD` — note that *other* apps sharing the same Groq org consume the same `100 RPD` pool!)
  - `max_tokens: 220` (~400–600 total tokens/req → ~`48,000` tokens/day max at full `80 RPD`)
  - **Fail-safe:** If another org app exhausts Groq's `100 RPD`, `/api/coach` returns `429` and `hybridIntelligence.ts` falls back cleanly to deterministic coaching with zero downtime.

---

## 3. Production Promotion Plan (Execute ONLY After Explicit Approval)

### Option 1 — Safest Initial Promotion (V3 Platform + Offline-First AI in Production)
*(Recommended first release: zero Production API secrets, zero quota risk!)*
1. Merge `vocal-chess-v3` → `main` via fast-forward or merge commit (`--no-ff`), never force-push.
2. Keep `[env.production.vars] PUBLIC_AI_ENABLED = "false"` and **0** secrets in Production.
3. Push `main` and deploy `npx wrangler pages deploy dist --project-name=vocal-chess --branch=main`.
4. Verify `https://vocal-chess.pages.dev/api/health` → `status: "ok"`, `publicAiEnabled: false`, `coachConfigured: false`, `adminOnlyAi: true`, `atomicQuotaMode: "supabase-rpc"`.
5. Keep V3 Preview (`https://vocal-chess-v3.vocal-chess.pages.dev`) for ongoing admin-only hybrid AI demonstrations.

### Option 2 — Enable Admin-Only Online AI on Production Later
1. Explicitly verify `public.ai_quota_policy.require_admin = true` in Supabase.
2. Set `GROQ_API_KEY`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY` strictly in Cloudflare `production.env_vars` (`secret_text`).
3. Flip `[env.production.vars] PUBLIC_AI_ENABLED = "true"` (keeping `ADMIN_ONLY_AI = "true"`).
4. Redeploy `main` and verify `/api/health` + guest `401` + admin 1-request sanity check.

---

## 4. Fast Rollback Plan (< 60 Seconds)

- **Instant AI Kill Switch (no redeploy required):**
  In Supabase SQL Editor:
  ```sql
  update public.ai_quota_policy set global_daily_limit = 0, require_admin = true where id = 1;
  ```
  *(Or set `PUBLIC_AI_ENABLED = "false"` in Cloudflare Pages Dashboard / `wrangler.toml` and redeploy — immediately drops `/api/coach` to `HTTP 503` while Stockfish, voice, accounts, and deterministic coaching stay 100% online.)*
- **Instant Frontend/Functions Rollback:**
  In **Cloudflare Dashboard → Workers & Pages → `vocal-chess` → Deployments**, click **Rollback** on the previous known-good V2 production deployment (`main` @ `4a1f76b`). Zero database reset needed — `001`–`003` SQL migrations are backward-compatible and additive.
- **Emergency Key Revocation:**
  Revoke `GROQ_API_KEY` inside **console.groq.com → API Keys** if unexpected usage ever appears.

---

## 5. Short Manual Checklist (Only Checks That Cannot Be Automated)

- [ ] **Live non-admin `/api/coach` check:** Sign into `https://vocal-chess-v3.vocal-chess.pages.dev` with Account B (non-admin) and confirm `/api/coach` returns `HTTP 403 ADMIN_REQUIRED` (already live-verified at the Supabase RPC layer in `23/23` + mocked at the edge in `v3-final.cjs`).
- [ ] **Physical built-in laptop microphone:** Test voice moves + `"explain last"` + `"hey Google"` on ordinary laptop mic with speaker TTS narration active.
- [ ] **Manual screen-reader pass:** Verify skip link, chessboard arrows, `ConfirmDialog`, and `PromotionDialog` with NVDA / VoiceOver / JAWS before claiming WCAG conformance.
- [ ] **Real mobile PWA install & offline relaunch:** Install `https://vocal-chess-v3.vocal-chess.pages.dev` on Android Chrome or iOS Safari, toggle airplane mode, play Stockfish offline, and confirm reconnect sync works.
