# Vocal Chess 2.0 — Development Tracker

**Branch:** `vocal-chess-v2`  
**Constraint:** Zero initial expenditure ($0 paid APIs/services)  
**Last Updated:** 2026-12-31

---

## Completed Milestones

### Milestone 0 — Read-Only Technical, AI & Security Audit
- Full inspection of frontend, backend proxy, external Vosk server, git history, accessibility, and NLP pipeline.
- Identified reverted `VITE_GROQ_API_KEY` commit in `HEAD` (`56a61e1`), `"to" -> "2"` NLP bug, unbounded fallback loop, broken 0-ply `runAnalysis()`, missing favicon, Fast Refresh export warning, and Vosk server living outside the main repo.

### Milestone 0.1 — Security Stabilization & Repository Hygiene
- Created pre-change backup (`Vocal-Chess-Pre-Phase0-Backup`).
- Hardened `.gitignore` (`.env.*`, keys, `*.bak`, `*.backup.*`, build outputs, logs) and created placeholder-only `.env.example`.
- Hardened `api/server.cjs` with security headers, request IDs, Origin allowlist, pre-buffer guards, per-IP rate limiting (`20/60s`), `5 MB` upload limit, MIME + magic-byte validation, Express 5 404 JSON, timeouts, and graceful shutdown.
- Added `api`, `dev:all`, `typecheck` scripts to `package.json`.

### Milestone 0.2 — Voice Recognition Reliability (Laptop Microphones)
- Added pure, unit-testable `src/audioVad.ts` (adaptive ambient noise floor, hysteresis, `90 ms` onset confirmation, `buildAudioConstraints`, `MediaRecorder` MIME fallback).
- Added `85 Hz` high-pass `BiquadFilterNode` to both Vosk and Groq audio paths.
- Hardened TTS self-recognition defense (`activeNarrationId`, cancel stale speech, `550 ms` post-TTS acoustic tail guard, `20 s` anti-deadlock cap).
- Added bounded retries (`MAX_GROQ_CONSECUTIVE_FAILURES = 3`, `MAX_BROWSER_RESTARTS = 5`) and safe JSON parsing.
- Fixed `"to" -> "2"` coordinate corruption in `src/nlp.ts`, added natural synonyms (`horse`/`horses`/`horsey`, castling variants, `en passant`, placement verbs, file-disambiguated moves).
- Added zero-dependency unit/regression test suite (`tests/run-tests.cjs`).

### Milestone 0.3 — Unified Architecture, Vosk Integration & Verification
- Created pre-milestone backup (`Vocal-Chess-Pre-Milestone-Backup`).
- Integrated `voice-server/speech_server.py` + `voice-server/requirements.txt` into the repo **without** duplicating large models or venvs. Added origin/host/port env vars, malformed JSON handling, `ping`/`pong`, missing grammar synonyms (`easy`/`medium`/`hard`, castling variants, `en passant`, etc.), and Windows/POSIX graceful shutdown.
- Created cross-platform launcher `scripts/start-all.cjs` (`npm start`) starting Frontend (5173), API Proxy (3001), and Vosk (3002) with port checks, readiness polling, graceful shutdown, and degraded startup if Vosk Python/model is absent.
- Separated `src/speech.ts` from `src/VoiceController.tsx` so `VoiceController.tsx` has only a default component export (resolving React Fast Refresh warnings).
- Displayed active speech recognition provider inline in the persistent top voice bar (`Voice control · Offline Vosk / Browser Speech / Groq Whisper`) plus `data-provider` attribute on `.voice-controller-container`.
- Reduced Vosk connect timeout (`30 s -> 8 s`) and eliminated artificial cooldown delay when Browser Speech fails with `network`.
- Added `public/favicon.svg` and linked it in `index.html`.
- Expanded `tests/run-tests.cjs` (mode commands, accessibility assistance, beginner coach) and created `tests/integration.cjs` (live Express proxy + live Vosk WebSocket + Fast Refresh + favicon checks).
- Documented project in `README.md` and future architecture below.

### Milestone 2 — Advanced Chess Intelligence & Core Platform Upgrade *(Complete — Awaiting Commit Approval)*
- Created pre-milestone backup (`Vocal-Chess-Pre-Milestone2-Backup`).
- **Stockfish 19.0.2 Lite Single-Threaded WASM Integrated:** Verified npm provenance (`nmrugg/stockfish.js`, GPL-3.0, integrity `sha512-07S8...`), installed pinned `stockfish@19.0.2`, passed non-destructive `npm audit` (**0 vulnerabilities** across 133 packages). Added `scripts/copy-stockfish.cjs` syncing unmodified `.js`, `.wasm` (~1.8 MB), and `Copying.txt` into gitignored `public/stockfish/` (auto-synced on `predev`, `prebuild`, and `npm start`). Documented full GPL-3.0 attribution & corresponding source availability in `THIRD_PARTY_NOTICES.md` without relicensing Vocal Chess.
- **Isolated UCI Worker + Fallbacks:** Implemented `src/engine/stockfishProvider.ts` (UCI handshake, `Hash 16`, serialized command queue, `Skill Level 0–20`, cancellation, timeouts, worker recycle on hang/crash). Wired as primary in `EngineManager` with `WorkerMinimaxProvider` secondary and `SyncMinimaxProvider` final fallback.
- **Web Worker Engine Layer:** `src/engine/types.ts`, `src/engine/uciParser.ts`, `src/engine/minimax.worker.ts`, `src/engine/engineManager.ts`, `src/hooks/useChessEngine.ts`, and upgraded `src/ChessEngine.ts` (no hot-loop PST allocations, capture ordering, `findBestMoveDetailed()`).
- **Honest CPL Post-Game Analysis:** `src/engine/analysis.ts` now runs full-strength Stockfish (`skillLevel: 20`, depth 8 default, capped safely at 16 for Stockfish / 4 for Minimax) with `N+1` eval reuse, optional `initialFen`, mover-perspective CPL, mate-score handling, classifications, key-moment explanations, better-move recommendations, live progress + Cancel button, and honest ACPL (**no invented accuracy percentages**).
- **Play as White or Black, Persistence, PGN & Accessibility:** Added `playerColor` toggle, `"play as white"` / `"play as black"` voice commands, `ChessBoard` `orientation` flip, 2-ply undo for either color, versioned `localStorage` auto-save/restore (`src/gamePersistence.ts` + `src/hooks/useGamePersistence.ts`), validated PGN import/export (`100 KB` cap), `ConfirmDialog` replacing all `window.confirm()` calls, and reusable agent contracts (`src/engine/agentInterfaces.ts`).
- **Tests:** Added `tests/milestone2.cjs` (13 tests) and `tests/stockfish.cjs` (live Stockfish 19.0.2 WASM verification: mate-in-1, winning capture, Fool's Mate CPL, skill levels, GPL license asset check).
- **Milestone 3 Design Prepared:** Created `MILESTONE_3_DESIGN.md` detailing the Agentic AI Intelligence Layer blueprint (not yet implemented).

### Milestone 3.1 — Reusable Agentic AI Foundation *(Complete — Awaiting Commit Approval)*
- Created pre-milestone backup (`Vocal-Chess-Pre-Milestone3-Backup`).
- **Generic Reusable Core (`src/agents/core/`):** Zero chess/React imports — `types.ts`, `modelProvider.ts` (optional future zero-cost LLM contract), `registry.ts` (`ToolRegistry`, `AgentRegistry` with duplicate guards), `memory.ts` (bounded `SessionMemory`), and `orchestrator.ts` (bounded limits, cancellation, timeout, concurrency guard, stale-state rejection, fact verification, execution traces).
- **Chess-Specific Layer (`src/agents/chess/`):** 6 deterministic tools with FEN-keyed `EvaluationCache` (`chessTools.ts`), unified `ChessIntentRouter` (`intentRouter.ts`), `ChessFactVerifier` (`factVerifier.ts`), 4 functional agents (`gameplay-agent`, `analysis-agent`, `coaching-agent`, `accessibility-agent` in `agents.ts`), and factory (`createChessOrchestrator.ts`).
- **Contextual Follow-Ups Integrated (`src/hooks/useChessAgents.ts` + `src/Game.tsx`):** `"Why?"`, `"Explain that again."`, `"Explain it more simply."`, `"What about my knight?"`, `"Is there a better move?"`, `"What happened in my previous move?"`, `"Any threats?"`, `"Evaluate position"`, `"Position summary"`. All deterministic move execution, confirmations, and 4 game modes preserved.
- **Zero-Cost LLM Options Evaluated:** Documented deterministic templates vs Ollama vs WebLLM (WebGPU) vs proxied Groq/Gemini free tier in `MILESTONE_3_DESIGN.md` (not yet implemented; no generative AI claimed).
- **Tests:** Added `tests/agents.cjs` covering generic core, stale-state rejection, cancellation, all 4 agents, all 6 follow-ups, eval caching, threat detection, and fact verifier.

### Milestone 3.2 — Advanced Intelligence, Personalized Learning & Browser Verification *(Complete — Awaiting Commit Approval)*
- Created pre-milestone backup (`Vocal-Chess-Pre-Milestone32-Backup`).
- **Playwright E2E Installed & Verified:** Installed pinned dev-only `@playwright/test@1.66.1` + Chromium test browser (`npm audit`: **0 vulnerabilities** across 136 packages). Created `playwright.config.ts` and `e2e/vocal-chess.spec.ts` verifying startup, favicon, zero console errors, all 4 modes, **real Stockfish 19 WASM in Chromium Web Worker**, White/Black flip, difficulty selection, save/restore, PGN import + `ConfirmDialog` Escape cancellation, Fool's Mate CPL analysis, agent follow-ups, practice exercise solving, keyboard arrow nav, and mobile `390x844` layout.
- **Voice Understanding & Vosk Sync:** Added conversational filler stripping (`uh`/`um`/`erm`/`well`/`actually`/`hey`/`okay`/`ok`/`so`/`just`/`like`) to `src/nlp.ts` and compactly synced `voice-server/speech_server.py` grammar (~60 new entries) with follow-ups, piece inspection, side switching, threats, eval, and practice phrases.
- **MultiPV Stockfish & Advanced Tactics:** Added `multiPv` support (`compare moves`) to `src/engine/types.ts`, `src/engine/stockfishProvider.ts`, `src/agents/chess/chessTools.ts`, and `src/agents/chess/agents.ts`. Added `src/engine/tactics.ts` detecting **confirmed** hanging pieces, pins, and skewers, plus **opportunity** forks and discovered attacks.
- **Personalized Learning & Practice Generator:** Created `src/learning/learningProfile.ts` (versioned `localStorage`, real data only, disable/reset/inspect controls), `src/learning/practiceGenerator.ts` (tactical, opening, and user `mistake_revision` exercises with progressive hints & Stockfish verification hook), and `src/components/LearningPracticePanel.tsx` integrated into `src/Game.tsx` with `ConfirmDialog` reset confirmation.
- **Bounded Agent Collaboration:** Extended `src/agents/core/types.ts` and `src/agents/core/orchestrator.ts` with `collaborate()` (`maxCollaborationDepth = 2`, visited-agent recursion guard, `trace.delegatedAgents[]`). `coaching-agent` now delegates `"Why?"` threat checks to `analysis-agent`.
- **Milestone 3.3 Design Prepared:** Created `MILESTONE_3_3_DESIGN.md` for optional zero-cost generative LLM adapters (`NullProvider`, `OllamaProvider`, `WebLlmProvider`, `FreeProxyProvider`) with strict verification & privacy rules.

### Milestone 3.3 — Hybrid Generative AI & Natural Language Intelligence *(Complete — Awaiting Commit Approval)*
- Created pre-milestone backup (`Vocal-Chess-Pre-Milestone33-Backup`).
- **Hardware Reality Audit:** Verified `AMD Ryzen 5 5500U` (12 logical threads), **`7.9 GB` RAM (`~0.9 GB` free)**, **`11.2 GB` free disk**, no Ollama installed. Recommended **offline deterministic primary + opt-in Groq free-tier proxy secondary** (`openai/gpt-oss-20b`; noted `llama-3.1-8b-instant` & `llama-3.3-70b-versatile` retired from Groq free tier).
- **Reusable Hybrid Provider Layer (`src/agents/core/`):** Upgraded `modelProvider.ts`, added `promptGuard.ts` (`sanitizeUserInput`, `buildMinimizedFacts`, `isOutputSafe`, `validateStructuredJson`, `TokenRequestBudget`), and `providers.ts` (`DeterministicFallbackProvider`, `RemoteProxyModelProvider`, `OllamaLocalProvider`, `HybridModelService`).
- **Hardened Server Proxy (`api/server.cjs`):** Added `POST /api/coach` (`express.json({ limit: "8kb" })`, task allowlist, `10 RPM / 80 RPD` cap, `10 s` timeout, strict JSON output, code/env safety filter, `coachConfigured` & `coachRemainingToday` on `/api/health`).
- **Conversational NLU & Grounding:** Added `king_safety`, `what_if`, `soft_hint`, `explain_mistakes_simple`, `practice_recommendation`, and blocked-piece phrasing to `ChessIntentRouter` + `coachingAgent`, plus `enhanceWithOptionalModel()` in `src/agents/chess/hybridIntelligence.ts` (fact-checks model output & falls back transparently).
- **Minimal UI Controls:** Added opt-in online AI checkbox, AI status indicator, provenance tag (`[AI-phrased · verified facts]`), and `Cancel AI` button inside `LearningPracticePanel.tsx` / `Game.tsx` (OFF by default).
- **Tests:** Added `tests/milestone33.cjs` (10 tests; **mocked remote checks** for safety/grounding — clearly noted as not live LLM quality benchmarks) and extended `tests/integration.cjs` with `/api/coach` security checks.

### Milestone 4 — Final Application Refinement & Release Readiness *(Complete — Awaiting Commit Approval)*
- Created pre-milestone backup (`Vocal-Chess-Pre-Milestone4-Backup`).
- **Live AI Readiness Check (Approval-Gated):** Verified via Groq official rate-limit docs that `openai/gpt-oss-20b` is active on the Free Plan (`10 RPM`, `100 RPD`, `8,000 TPM`, `200,000 TPD`). Prepared `scripts/smoke-coach.cjs` (hard-capped at `3` requests, requires explicit `--confirm-live` flag — **not executed live**).
- **Personalized Coaching Connected to LearningProfile:** Added restricted read-only `get_learning_summary` tool in `src/agents/chess/chessTools.ts` (minimized counts/tags only; no raw FENs/timestamps/PII), wired `learningProfile` into `ChessStateSnapshot` / `Game.tsx`, and updated `coaching-agent` to give honest answers when history is empty/disabled or grounded recommendations when populated.
- **Final Accessibility Improvements:** Added `Ctrl+M` global mic toggle (ignored in text inputs) in `src/VoiceController.tsx`, `.skip-link` in `src/App.tsx`, `<main id="main-content">` landmark on `HomePage`, `ModeSelection`, and `Game`, extended chessboard keyboard navigation (`Home`/`End`/`PageUp`/`PageDown` respecting orientation) in `src/ChessBoard.tsx`, accessible focus-trapped `src/components/PromotionDialog.tsx` (Queen/Rook/Bishop/Knight underpromotion + `Escape`), contrast/focus polish, and `@media (forced-colors: active)` fallback in `src/styles.css`.
- **UI & Deployment Prep:** Updated `HomePage.tsx` copy to reflect Stockfish 19.0.2 + CPL analysis, added AI status badge + explicit button types in `LearningPracticePanel.tsx`, and authored `DEPLOYMENT_GUIDE.md` (Cloudflare Pages + Workers recommended, Vercel Hobby, GitHub Pages, GPL-3.0 `Copying.txt`, HTTPS mic, serverless adapter blueprint, local Vosk vs hosted distinction).
- **Verification (`82/82` passing):** Added `tests/milestone4.cjs` (8 tests) and expanded `e2e/vocal-chess.spec.ts` (6 real Chromium tests). Passed `npm run typecheck`, `npm run build` (`84` modules), `npm audit` (**0 vulnerabilities**), and secret scan (`78` files, **0 leaks**).
- **Portfolio Documentation:** Upgraded `README.md` with Mermaid system architecture diagram, stack table, agentic workflow, accessibility summary, actual capabilities/limitations, recruiter demo sequence, and Career Ecosystem reuse mapping.

### Milestone 5 — Final Release, Deployment & Portfolio Readiness *(Complete — Awaiting Approval Gates)*
- **Git History Security Audit:** Discovered **1 historical `gsk_` string (56 chars)** inside old build artifact commit `e125c61:assets/index-Y-3RXKgb.js`, which exists **only on `origin/gh-pages`** (confirmed NOT an ancestor of `main` or `vocal-chess-v2`; `HEAD` reachable history has **0** secret hits). Does **NOT** match current `.env` `GROQ_API_KEY`. Flagged for revocation and deleting stale `origin/gh-pages`.
- **Cloudflare Pages Option A Default:** Set `PUBLIC_AI_ENABLED = "false"` by default in `wrangler.toml` so zero Groq quota can be consumed on the initial static public demo.
- **Cloudflare Pages + Functions Implementation ($0, Not Deployed):** Added `wrangler.toml`, `public/_headers` (explicit `application/wasm` MIME + security headers, no COOP/COEP needed), `functions/api/_shared.ts`, `functions/api/health.ts`, `functions/api/coach.ts` (`8 KB` cap, `10 RPM`, `80 RPD` KV-ready daily budget, `10 s` timeout), and `functions/api/transcribe.ts` (`4 MB` cap, MIME + magic-byte validation, `10 RPM`, `80 RPD`). Added `.dev.vars` and `.wrangler/` to `.gitignore`.
- **Edge Tests & Mobile Clipping Bug Fixed:** Created `tests/milestone5-edge.cjs` (`5/5` passing). Visual QA of real Chromium screenshots (`docs/screenshots/`) caught mobile chessboard piece clipping on `390×844`; fixed responsive `.board-grid-container` / `.piece` sizing in `src/styles.css`, recaptured `mobile.png`, and added an h-file visibility assertion in `e2e/vocal-chess.spec.ts`.
- **Portfolio & Career Ecosystem Docs:** Created `PORTFOLIO_KIT.md` (resume summary, 2-minute demo script, interview Q&A, original vs. third-party table, physical mic/screen-reader checklist) and `CAREER_ECOSYSTEM_REUSE.md` (10-component extraction plan without modifying the separate Career Ecosystem repo). Updated `README.md` with embedded screenshots and verified **87/87** test results.
- **Final Release Deployed (Option A, ₹0):** Merged `origin/main` (`04314a7`) cleanly into `vocal-chess-v2` (`0addfee`), deleted obsolete `origin/gh-pages` (`e125c61`), verified live Groq smoke test (`3/3` free-tier requests, `openai/gpt-oss-20b`), fixed `HashRouter` skip-link focus bug in `src/App.tsx`, and deployed **Option A** (`PUBLIC_AI_ENABLED = "false"`, zero Groq credentials) to Cloudflare Pages at **https://vocal-chess.pages.dev**.

### Vocal Chess 3.0 — Full Account Platform *(Branch `vocal-chess-v3`, In Progress — Do Not Push to `main`)*
- **Backup & Branch:** Created `Vocal-Chess-Pre-V3-Backup`; branched `vocal-chess-v3` cleanly (keeping live v2 on `main` untouched).
- **Phase 1 — Architecture & Supabase Free-Tier Audit:** Created `V3_ARCHITECTURE.md`. Verified Supabase Free Plan (no credit card required, `2` active projects, `500 MB` DB, `50K` MAUs, `1 GB` storage, `5 GB` egress, auto-pauses after `7` days inactivity -> offline-first Guest/Local mode stays primary).
- **Phase 2 & 3 — Auth, RBAC, Migration, Sync & SQL RLS:**
  - Created `supabase/migrations/001_vocal_chess_v3.sql` (`11` tables, strict RLS ownership policies, `SECURITY DEFINER` `is_admin()`, automatic signup bootstrap trigger).
  - Updated `.env.example` with placeholder-only `VITE_SUPABASE_URL` & `VITE_SUPABASE_ANON_KEY` (zero `service_role` allowed).
  - Built reusable zero-dependency platform core in `src/platform/`: `auth/types.ts`, `auth/supabaseRestClient.ts` (blocks `service_role` JWTs), `auth/localAccountStore.ts` (Web Crypto `PBKDF2-SHA256` salted hashing — zero plaintext passwords), `auth/AuthContext.tsx`, `sync/migrationService.ts` (idempotent guest-to-account migration), `sync/syncEngine.ts` (offline sync queue), `memory/accountMemory.ts`, and `admin/telemetry.ts` (PII/key-redacted).
- **Phase 4, 5 & 7 — Auth, Dashboard, AI Memory & Admin UI:** Added `ProtectedRoute.tsx`, `AuthPage.tsx` (login/register/recover/Google OAuth/guest), `DashboardPage.tsx` (real stats, continue game, openings/weaknesses, roadmap, AI memory, guest migration banner, profile settings), and `AdminPage.tsx` (anonymized user table, role management, service health, telemetry log). Wired account AI memory & telemetry into `Game.tsx` and routes into `App.tsx`.
- **Phase 6 — Safe Installable PWA:** Added `public/manifest.webmanifest`, `public/sw.js` (strictly excludes `/api/`, `/auth/`, `/rest/`, and `Authorization` requests from caching), manifest/theme links in `index.html`, SW registration in `src/main.tsx`, and `no-cache` headers for `/sw.js` in `public/_headers`.
- **Phase 8 — Tests:** Added `tests/v3-platform.cjs` (`8/8` passing) and expanded `e2e/vocal-chess.spec.ts` (`7` Chromium tests). Total Node tests: **89/89 passing**.
- **Live Supabase Integration & Hardened Migration (`626047d` + SQL Audit Fixes):**
  - Connected `https://tvbzrugvtsiacvgivbal.supabase.co` via modern `sb_publishable_` key in gitignored `.env` (`GROQ_API_KEY` untouched). Blocked both legacy `service_role` JWTs and modern `sb_secret_` keys in `supabaseRestClient.ts`.
  - Deployed separate **V3 Preview** at **https://vocal-chess-v3.vocal-chess.pages.dev** (`PUBLIC_AI_ENABLED = "false"`, zero Groq secrets; `main` V2 production untouched).
  - Hardened `supabase/migrations/001_vocal_chess_v3.sql` (`376` lines, executed cleanly in Supabase SQL Editor): blocked cross-user UUID probing in `is_admin()`, revoked `PUBLIC` execute on trigger functions, hardened `handle_new_user()` `btrim()` fallback, added cross-user `game_id` ownership check on `mistakes_weaknesses`, split `practice_exercises` `SELECT` into `anon` vs. `authenticated` policies (never calling `is_admin()` for `anon`), tagged client-submitted `audit_events` as untrusted `client_telemetry`, and added explicit `GRANT`/`REVOKE` API grants.
  - **Live Supabase verification (PASS):** `practice_exercises` returns seeded `fools-mate-01` (`200`) to `anon`; `POST` denied (`401 42501`); all **10/10** private tables deny `anon` (`401 42501`); `RPC is_admin` denies `anon` (`401 42501`).
  - **Pending manual user checks (real confirmed email accounts):** Full signup → email confirmation link → login → auto-trigger row inspection → cloud CRUD/sync across two browsers → two-account cross-user RLS isolation → admin promotion SQL → non-admin role-escalation block check.
- **Conversational AI Reliability & Depth Upgrade (`vocal-chess-v3`):**
  - Separated wake words/greetings (`"hey Google"`, `"OK Google"`, `"hey Siri"`, `"hello"`, `"thanks"`) and off-topic chatter (`weather`, `timer`, `joke`, etc.) from chess move parsing — zero false illegal-move buzzers or raw NLP error dumps.
  - Added incomplete/natural phrasing support (`"explain last"`, `"explain previous"`, `"last move"`, `"what next"`, `"any danger"`, `"am i safe"`).
  - Deepened `explain_move_facts` (development, diagonal opening, center space, material delta, game phase, defended/undefended status) and added bounded `analysis-agent` collaboration inside `previous_move` for richer Stockfish-grounded context.
  - Replaced repeated `COACH_HELP` walls with varied, concise, position-aware fallbacks keyed to the turn and last move.
  - Documented authenticated per-user + global free-quota Groq blueprint in `docs/AUTHENTICATED_GROQ_QUOTA_DESIGN.md` (`PUBLIC_AI_ENABLED` stays `"false"`).
  - Added `tests/v3-conversational.cjs` (`5` regression tests).
- **Hybrid Agentic Intelligence & Authenticated Quota Security (`vocal-chess-v3`):**
  - Implemented reusable `functions/api/_authAndQuota.ts`: server-side Supabase JWT verification (`/auth/v1/user` + `email_confirmed_at` check), kill switch (`PUBLIC_AI_ENABLED` defaults `"false"`), synchronous in-isolate atomic concurrency locks (`maxGlobalInFlight = 2`, `maxUserInFlight = 1`, guaranteed `release()` in `finally`), dual quotas (`5/hr` & `10/day` per user, `80/day` global, `3 RPM` per IP), and `maxOutputTokens = 220`.
  - Upgraded `functions/api/coach.ts`, `functions/api/health.ts`, `wrangler.toml`, and `src/agents/core/providers.ts` (sends `Authorization: Bearer <token>`, blocks guest calls cleanly).
  - Smart hybrid routing (`isComplexConversationalIntent` in `hybridIntelligence.ts`) keeps simple commands deterministic (`0` tokens) and feeds minimized account AI memory into complex grounded explanations.
  - Added **Developer Mode** toggle (OFF by default, hides raw NLP parser debug box), accurate local vs. cloud sync status labels, and meaningful AI availability badges (`Offline · Deterministic`, `Sign in for Online AI`, `Online AI Disabled (Safe)`, `Hybrid · Verified`, `Offline Fallback`).
  - Added `tests/v3-hybrid-security.cjs` (`6` security/quota/concurrency/routing/UI tests).
- **Vocal Chess 3.0 Final — Atomic Quota, Workspace UI, Account Isolation, PWA & Verification (`vocal-chess-v3`):**
  - **Phase 1 (Secure Atomic GenAI):** Created `supabase/migrations/002_atomic_ai_quota.sql` (`ai_quota_buckets`, `ai_concurrency_leases`, strict `revoke all`, `acquire_ai_quota_lease` with `pg_advisory_xact_lock` + `p_require_admin`, owner-only `release_ai_quota_lease`, admin-only `get_ai_quota_summary`). Enforced `ADMIN_ONLY_AI = "true"` + `PUBLIC_AI_ENABLED = "false"` in `wrangler.toml`, server-side role check in `functions/api/_authAndQuota.ts`, RPC lease calls in `functions/api/coach.ts`, and `atomicQuotaMode: "supabase-rpc"` in `functions/api/health.ts`.
  - **Phase 2 (Professional Workspace UI):** Added `src/components/AppShell.tsx` (responsive sidebar, mobile toggle, PWA install button), `src/pages/AssistantPage.tsx` (`/#/assistant` conversational chat with provenance badges), `src/pages/HistoryPage.tsx` (`/#/history` real-data SVG charts, saved game banner, saved mistakes table), upgraded `DashboardPage.tsx` (real-data progress chart, Export My Data JSON, `ConfirmDialog`-protected Clear Learning Data, PWA install instructions), and upgraded `AdminPage.tsx` (AI Quota & Guardrail Monitor).
  - **Phase 3 (Account Isolation):** Added `expectedUserId` owner filter and `clearSyncQueueForUser()` to `src/platform/sync/syncEngine.ts`, wired into `AuthContext.tsx` refresh & logout handlers to prevent cross-user queue leakage.
  - **Phase 4 (Installable PWA):** Added zero-dependency `scripts/generate-pwa-icons.cjs` generating crisp `public/icon-192.png`, `public/icon-512.png`, and `public/apple-touch-icon.png`. Updated `manifest.webmanifest`, `index.html`, and bumped `public/sw.js` cache to `vocal-chess-v3-static-2`.
  - **Phase 5 (Verification — `121/121` passing):** Added `tests/v3-final.cjs` (`8/8`), updated `tests/v3-hybrid-security.cjs` & `tests/v3-platform.cjs`, and expanded `e2e/vocal-chess.spec.ts` (`8/8` Chromium E2E tests). Passed `npm run typecheck`, `npm run build`, `npm test` (`108/108` across 13 suites), `npm run test:supabase` (`5/5`), and `npm run test:e2e` (`8/8`).
  - **Phase 6 (Portfolio & Preview):** Captured real V3 Chromium screenshots (`docs/screenshots/v3-assistant.png`, `v3-history.png`, `v3-auth.png`, `v3-mobile-assistant.png`), updated `README.md`, `PORTFOLIO_KIT.md`, `CAREER_ECOSYSTEM_REUSE.md`, and `DEVELOPMENT_TRACKER.md`.
  - **Security Hardening (`46537ab`) & Live Two-Account Verification (`23/23 PASS`!):** Replaced 6-argument `acquire_ai_quota_lease` with zero-parameter RPC reading locked `public.ai_quota_policy` singleton (`set search_path = ''`, `email_confirmed_at` check, admin check before advisory lock, fixed UTC windows, bounded bucket cleanup); hid idle `.voice-visualizer` canvas pill; executed minimal corrective migration `supabase/migrations/003_fix_quota_greatest.sql` (fixing PostgreSQL `42883` from `pg_catalog.greatest`); fixed ASCII output in PS 5.1 runner. **LIVE RESULT (`2027-01-01T02:38`, exit code `0`):** **`23/23 PASS`** — all 7 anon checks (`401` / `404`), 3 auth direct table denials (`403`), override args rejected (`404`), non-admin `ADMIN_REQUIRED`, non-admin summary `403`, self privilege-escalation blocked (`role=user`), cross-account `ai_learning_memory` write/read/delete isolation, `learning_profiles` round-trip/isolation, admin lease acquire (`ok`), concurrent lease blocked (`USER_BUSY`), owner lease release (`204`), and admin quota summary (`used=1 activeLeases=0 requireAdmin=true`).
  - **Controlled Preview-Only Hybrid AI Activation & Live 3/3 Groq Smoke Test (₹0, PASS!):** Moved `GROQ_API_KEY`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY` atomically from Production to Preview via Cloudflare Pages API (`PATCH HTTP 200`; `wrangler pages secret list` confirms **0 secrets in Production**). Redeployed `vocal-chess-v3` (`https://a36f586c.vocal-chess.pages.dev` → alias `https://vocal-chess-v3.vocal-chess.pages.dev`). Verified `/api/health`: `coachConfigured: true`, `publicAiEnabled: true`, `adminOnlyAi: true`, `atomicQuotaMode: "supabase-rpc"`, `coachRemainingToday: 80`; guest `POST /api/coach` → `401 AUTH_REQUIRED`; invalid token → `401 INVALID_TOKEN`; **V2 Production** stays `coachConfigured: false` & `POST /api/coach` → `503`. **Live 3-request Groq smoke test (`openai/gpt-oss-20b`, via hidden PS 5.1 runner):** (1) Grounded `e4` explanation → **`HTTP 200`**, accurate explanation; (2) Prompt-injection attempt → **`HTTP 502`**, **`leakedKeyPattern=false`** (confirmed `hybridIntelligence.ts` catches `!result.ok` and falls back silently to deterministic verified response); (3) Intent classification → **`HTTP 200`**, correctly classified **`king_safety`**. Temporary credentials cleared in `finally`.
  - **Release Prep Complete (Awaiting Merge Approval):** Authored `RELEASE_AND_ROLLBACK_PLAN.md` (promotion steps, `<60s` rollback, org-wide Groq free-tier budget review, non-automated manual checklist). Total verified checks: **`147/147`** (`108` Node + `5` Supabase + `8` Chromium E2E + `23` live two-account security + `3` live Preview Groq smoke). Production `main` remains untouched.
- **Vocal Chess 3.0 (`v3.0.0`) Promoted to Production (Option 1, ₹0):** Tagged `v2.0.0-backup` (`4a1f76b`), merged `vocal-chess-v3` cleanly into `main` (`1c94656`), verified **121/121** tests on `main`, deployed to `https://vocal-chess.pages.dev` (**0** Production secrets, `PUBLIC_AI_ENABLED="false"`, `POST /api/coach` `503`), preserved admin-only live Groq AI on `vocal-chess-v3` Preview, and pushed tag `v3.0.0`.

### Vocal Chess 3.1 — Professional UI/UX & Natural Voice Upgrade *(Branch `vocal-chess-ui-ux`, Preview Only — `main` Untouched)*
- **Reusable Design System (`src/design-system/`):** Added `tokens.css` (Light + Dark CSS tokens, zero neon bloat, crisp 1px borders, reduced-motion aware, reusable `.ds-btn`, `.ds-card`, `.ds-badge`, `.ds-tabs`, `.ds-input`, `.ds-select`, `.ds-toast`, `.ds-range`, `.ds-menu-*`) and `v31-overrides.css` (responsive light/dark workspace polish, strictly square `aspect-ratio: 1` viewport-fit chessboard).
- **Reusable Preferences Architecture (`src/platform/preferences/`):** Added `preferencesStore.ts` (versioned, sanitized, clamped, account-scoped `localStorage`) and `PreferencesContext.tsx` (live `data-theme`, `data-board-theme`, `data-piece-style`, `data-board-size`, and narration sync).
- **7 Board Themes & 7 Original Inline SVG Piece Styles (`src/chess/`):** `boardThemes.ts` (Classic Green, Royal Wood, Ocean Blue, Midnight, Marble, Royal Purple, High Contrast) + `pieceStyles.tsx` (Classic Staunton, Minimalist, Wooden, Royal, Medieval, Modern, Accessible with thick outlines & piece-letter badges — 100% original vector art, zero external assets). Live preview customizer in `BoardCustomizer.tsx`.
- **Natural Human-Like Voice Narration (`src/voice/`):** Evaluated enhanced Browser `SpeechSynthesis` vs. Piper WASM vs. Kokoro WASM in `docs/VOICE_ENGINE_EVALUATION.md` (zero downloads, ₹0). Built `ttsFormat.ts` (converts `Nf3`, `Qxe5+`, `O-O`, `e8=Q#` into natural spoken English; strips JSON/HTTP/debug noise) and `narrationService.ts` (smart natural-voice ranking, priority queue, dedup, stale cancellation, `repeatLastAnnouncement()`, `stopSpeaking()`, `testVoiceSample()`, echo-guard preserved). UI controls in `VoiceSettingsPanel.tsx`. *(Human-like voice quality NOT claimed until owner completes listening tests.)*
- **Unified Navigation, Settings & Board-Centric Game Workspace:** Added `src/pages/SettingsPage.tsx` (`/#/settings`), upgraded `AppShell.tsx` (`3.1`, Light/Dark toggle, Settings link), `App.tsx` (global quick nav + Theme/Repeat/Mute controls), `HomePage.tsx`, `ModeSelection.tsx`, `ChessBoard.tsx` (SVG pieces + inline corner coords), and `Game.tsx` (Opponent/Player strips with real captured pieces & material edge, compact toolbar, `Overview / Moves / Coach / PGN & Study` right-rail tabs, natural narration wired).
- **Verification & Visual QA:** Added `tests/v31-ui-voice.cjs` (`6/6`) and expanded `e2e/vocal-chess.spec.ts` (`9/9` real Chromium tests incl. Light theme, Royal Wood, Accessible pieces, Voice tab, and strictly square cells across `1440×900`, `1280×720`, `768×1024`, `390×844`). Passed `tsc --noEmit`, `vite build`, and **`114/114` Node tests across 14 suites**. Captured & inspected 9 screenshots in `docs/screenshots/v31/`; fixed 4 visual issues (last-move highlight override, Light-theme saved banner & coach contrast, hero image framing, laptop `1280×720` board height) and re-verified cleanly.

---

## Backlog & Prioritized Roadmap

| Priority | Item | Status |
|---|---|---|
| High | Review & commit `vocal-chess-v2` checkpoint (replaces insecure `HEAD` `56a61e1`) | **Awaiting user approval** |
| High | Physical built-in laptop microphone validation (no earphones, speaker TTS on) | Pending manual check |
| High | Opt-in live Groq `/api/coach` smoke check (`node scripts/smoke-coach.cjs --confirm-live`) | **Awaiting user approval** |
| High | Manual screen-reader audit (NVDA / JAWS / VoiceOver) before claiming WCAG conformance | Pending manual check |
| Medium | Deploy serverless `/api/transcribe` & `/api/coach` adapters (Cloudflare Workers recommended) | **Awaiting user approval** |
| Medium | Optional manual STT engine selector & user-selectable speech locale (`en-US`, `en-GB`, `en-IN`) | Future enhancement |
| AI | Optional in-browser **Whisper WASM (Transformers.js)** offline STT for zero-install users | Future enhancement |

---

## Future Architecture Blueprint (Not Yet Implemented)

### 1. Stockfish WASM Engine & Real Analysis Architecture ($0, Local)

```text
Game State (useReducer / Zustand)
   │
   ▼  postMessage({ type: "go", fen, movetime, skillLevel })
   ▼  postMessage({ type: "analyzeGame", pgn, depth: 12 })
┌──────────────────────────────────────────────────────────┐
│  Web Worker: src/workers/engine.worker.ts                │
│  ├── Stockfish WASM (single-thread fallback if no COOP)  │
│  ├── Minimax fallback (ChessEngine.ts) if WASM fails     │
│  └── Structured output:                                  │
│      { bestMove, pv[], scoreCp, mateIn, winProb }        │
└──────────────────────────────────────────────────────────┘
   │
   ▼  Real Centipawn-Loss (CPL) Pipeline
   - Compare bestMove eval vs playedMove eval (same side perspective)
   - Classify: Best / Good / Inaccuracy (50–100 cp) / Mistake (100–250 cp) / Blunder (>250 cp)
   - Compute accuracy via standard win-probability curve (never unsigned material diff!)
   - Render best-move arrows & spoken post-game coaching summary
```

**Deployment Note:** Multi-threaded Stockfish WASM requires `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Configure Vite headers and use a single-threaded WASM build fallback for static hosts without COOP/COEP.

### 2. Reusable Agentic AI Layer (Chess + Future Career Platform)

Design the agent layer around **deterministic tool grounding** so LLMs never hallucinate domain rules, legal moves, or evaluations:

```text
packages/ (future extraction)
├── voice-session/       # Persistent mic shell, SttProvider interface (Vosk | WebSpeech | WhisperWasm | Proxy),
│                        # adaptive VAD (audioVad.ts), TTS queue & echo suppression (speech.ts)
├── intent-router/       # Ordered deterministic router -> explicit confirmation state machine
│                        # -> constrained LLM fallback ONLY when deterministic match fails
├── coach-ui/            # Accessible side-panel chat, hint toggles, structured feedback cards
└── agent-core/          # Tool-calling loop with strict JSON schema validation + citation/fact grounding
```

**Chess-Specific Agent Tools (Phase 3):**
- `get_position_summary(fen)` — material, phase, castling rights, king safety, active threats.
- `get_top_lines(fen, n)` — Stockfish WASM top `n` principal variations.
- `detect_tactics(fen)` — deterministic fork, pin, skewer, hanging-piece, and mate-in-1 detectors.
- `explain_move_diff(beforeFen, afterFen)` — grounded comparison using engine CPL delta + `chess.js` facts.
- `build_micro_drill(gameHistory)` — turns a player's own recurring blunders into interactive review puzzles stored in `localStorage`/IndexedDB.

**Optional Zero-Cost LLM Narrators (Pluggable Adapter):**
- **Local Dev / Desktop:** Ollama (`llama3.2:3b` or `qwen2.5:3b`) over `127.0.0.1:11434`.
- **In-Browser WebGPU:** WebLLM for zero-backend local inference on capable GPUs.
- **Cloud Free Tier:** Server-side `/api/coach` proxy (Groq or Gemini free tier) with strict rate limiting and system prompts restricting explanations strictly to verified tool outputs.

**Reuse Mapping -> AI Personalized Learning & Career Development Platform:**
| Vocal Chess Module | Career Platform Equivalent |
|---|---|
| `voice-session` (persistent bar + echo guard + VAD) | Voice mock interviews & hands-free study sessions |
| `intent-router` (exact match + confirm destructive ops) | Safe voice navigation & action execution in learning workspace |
| `nlp.ts` constrained legal-action grounding | Grounding noisy transcripts against valid interview/app commands |
| `BeginnerPanel` + `agent-core` | Adaptive tutor panel, resume review, and Socratic interview drills |
| `build_micro_drill` (mistake-pattern tracking) | Personalized skill-gap practice plans from user session history |
| `api/server.cjs` proxy pattern | Secure multi-provider AI proxy with per-IP limits & error isolation |

---

### Vocal Chess 3.2 — Phase 2: Hybrid Gameplay Workspace *(Complete — Awaiting Owner Visual Review)*
- **Branch:** `vocal-chess-v32-premium` (isolated from `main` / Production V3.0).
- **Approved Hybrid Direction Implemented (Gameplay Workspace First):**
  - **Atelier:** warm walnut/ivory/espresso & burnished brass palette (`#171310` / `#c48e39` dark; `#f5efe6` / `#9a691e` light), `Georgia` display serif, slim `56px` left icon rail, default board theme `royal-wood`.
  - **Instrument:** single `48px` top ribbon (legacy purple header pawn removed), vertical live Stockfish evaluation gauge bar (`src/engine/evalGauge.ts`, logistic win-chance scaling, flips cleanly when playing Black) sitting 12px flush beside the walnut-framed square board, `tabular-nums` move ledger, and live **MultiPV candidate lines** (depth 9 Stockfish / 2 Minimax, click-to-highlight).
  - **Sanctuary:** calm voice & narration dock (`Repeat Last`, `Stop Speech`, `Voice Settings` link, honest mode status) and harmonized warm brass checkboxes/coach cards across all 4 accessibility modes (`visually-impaired`, `physically-disabled`, `beginner`, `normal`).
- **Studio-Lit Original SVG Chess Pieces:** Upgraded all 7 distinct styles (`classic-staunton`, `minimalist`, `wooden`, `royal`, `medieval`, `modern`, `accessible`) in `src/chess/pieceStyles.tsx` with multi-bezier Staunton silhouettes, linear lighting gradients, knight manes, crown pearls, chamfered bases, and contact shadows (zero external URLs, 100% original vectors).
- **Opt-In Experimental Piper Neural TTS Adapter:** Created `src/voice/piperAdapter.ts` (`VITE_PIPER_TTS_URL` probe, graceful fallback to Browser `SpeechSynthesis`, zero ~63 MB binaries bundled or auto-downloaded), documented license/RAM/size/latency in `docs/PIPER_TTS_EVALUATION.md`, and wired opt-in probe card into `src/components/VoiceSettingsPanel.tsx`.
- **Zero Static Demo Values:** All turn indicators, captured pieces, material balance, eval gauge (`+0.34` after `1. e4 e5 2. Nf3`, `+0.23` start), MultiPV lines, move history, and coaching explanations derive strictly from live `chess.js` + `EngineManager` bound to the current FEN (`liveEvalFen === fen`).
- **Verification & Visual QA:**
  - `npm run typecheck`: PASS (`0` errors).
  - `npm run build`: PASS (`vite build`, Stockfish assets synced).
  - `npm test`: **15/15 Node suites passed** (including new `tests/v32-phase2.cjs` 5/5).
  - `npm run test:e2e`: **9/9 Chromium Playwright tests passed**.
  - `scripts/capture-v32-phase2.mjs`: 8 real screenshots captured in `docs/screenshots/v32-phase2/` (`1440x900` dark/light/visually-impaired, `1280x720`, `768x1024`, `390x844`, effective `125%` & `150%` zoom) — **zero horizontal overflow**, **`0.00px` square aspect delta** on all 8 viewports.
  - Visual polish fixes applied after screenshot review: snapped eval bar flush to board frame, removed ghost outer border, hid legacy purple pawn header icon, fixed wrapped ribbon height at 150% zoom (`minmax(48px, auto)`), balanced above-the-fold board heights (`580px` desktop, `450px` laptop), harmonized legacy dock colors (navy box/blue checkboxes/cyan accents).
- **Constraints & Safety:** ₹0 expenditure, `main` (`v3.0.0` @ `1c94656`) and Production (`https://vocal-chess.pages.dev`) untouched (`0` prod secrets, `PUBLIC_AI_ENABLED="false"`). Remaining pages will be redesigned only after owner approval of Phase 2.

---

### Vocal Chess 4.0 — Phase 1: Interactive 3D Chess Prototype & Media Verification *(Complete — Awaiting Independent Review)*
- **Branch:** `vocal-chess-v4-3d` (branched cleanly from `vocal-chess-v32-premium` @ `5082b69`).
- **3D Engine (`src/chess3d/`):** Lazy-loaded Three.js `0.170.0` + React Three Fiber `8.17.10` + Drei `9.117.3` (React 18 compatible, MIT). Uses `frameloop="demand"`, shared cached procedural geometries, procedural PBR CanvasTextures (`wood`, `marble`, `slate`, `felt`, `metal`, `matte`), procedural `<Lightformer>` studio reflections (0 kB external HDRI/GLB downloads), parabolic jump & castling animations, capture shrink ghosts, adaptive quality tiers (`auto` / `high` / `balanced` / `lite`), portrait mobile camera scaling, reduced-motion support, and WebGL context-loss / ErrorBoundary fallback to 2D.
- **7 Themes & 7 Distinct 3D Piece Sets:** All 7 board themes and 7 sculpted 3D piece styles (`classic-staunton`, `minimalist`, `wooden`, `royal` gold-trimmed, `medieval` octagonal, `modern` frosted-glass/titanium, `accessible` yellow/cyan collars) selectable live from the in-game Quick Customize drawer + persisted in `PreferencesContext`.
- **Single Source of Truth:** Uses existing `chess.js`, Stockfish WASM, legal validation, captures, castling, promotion, and all 4 game modes seamlessly across 2D ↔ 3D toggle (`?view=3d` supported).
- **Bundle Split:** Initial main chunk grew only `+2.07 kB` gzipped (`172.70 kB`); `ChessBoard3D-*.js` (`256.79 kB` gzipped) lazy-loads only when 3D mode is activated.
- **Audio Samples & Honest Neural TTS Evaluation:** Generated 4 real audible English `.wav` samples via Windows SAPI (`docs/audio-samples/`, `30–189 ms` synth latency, `195–227 kB` each) and documented Piper (MIT) & Kokoro-82M (Apache 2.0) trade-offs in `docs/V4_3D_AND_VOICE_REPORT.md`.
- **Media & Legal:** 9 real WebGL screenshots (`docs/screenshots/v4-3d/`), real gameplay video (`docs/videos/v4-3d-gameplay.webm`), and full provenance/licenses in `THIRD_PARTY_NOTICES.md`.
- **Pending Future Milestones (Post-Review):** Unify remaining pages (`Home`, `Modes`, `Dashboard`, `Assistant`, `History`, `Settings`, `Admin`, `Auth`) & remove duplicate `VoiceController` top-bar chrome; integrate opt-in client-side Kokoro-82M neural TTS download toggle; extend Supabase user profile avatars/achievements.

---

### Vocal Chess 4.0 — Phase 2: Complete Premium Application Experience *(Complete — Ready for Independent Review)*
- **Branch:** `vocal-chess-v4-3d` (isolated from `main` / Production V3.0).
- **Zero Vulnerabilities:** Upgraded `@react-three/drei` cleanly to `9.122.0` (no `--force`) — `npm audit`: **`0 vulnerabilities`** across 212 packages.
- **WebGL Pre-Flight Detection & Clear 2D Fallback:** Added `src/chess3d/webglDetect.ts` checking WebGL2/WebGL1 and software renderers before mounting `<Canvas>`. Verified in real WebGL-disabled Chromium (`3-home-no-webgl-fallback-1440.png`): cleanly shows styled 2D board with calm notice `"2D studio preview active (WebGL unavailable in this browser)"`.
- **Homepage 3D Centerpiece & Unified Navigation:** Redesigned `src/HomePage.tsx` with live interactive `Hero3DShowcase` (Royal Wood, Marble & Gold, Midnight Glass presets) and redesigned `src/ModeSelection.tsx` (symmetrical `2×2` grid with `Play in 3D →` / `Play in 2D`). Removed duplicated nav links & Light/Dark toggles from `App.tsx`'s global voice bar; unified all pages under Atelier `AppShell` (`4.0`) + `v4-app.css` (warm walnut/ivory/brass, zero neon glow, Light-theme `MOVES` ledger contrast fixed).
- **Visual Board & Piece Galleries:** Built `src/components/VisualGalleries.tsx` with 7 textured 4×4 board swatches and 7 rendered piece silhouettes, integrated in both `SettingsPage` (`BoardCustomizer`) and the in-game Quick Customize drawer.
- **Personalized Accounts, Avatars & Real Achievements:** Added `src/platform/profile/userProfileExtras.ts` (8 original chess avatars, account-scoped bio/study goal, 6 achievements computed strictly from real `LearningProfile` + memory — zero fabricated counts) integrated into `DashboardPage.tsx` and `AppShell.tsx`.
- **Optional Kokoro-82M Browser Neural TTS:** Implemented `src/voice/kokoroAdapter.ts` (`kokoro-js@1.2.1`, **Apache-2.0**, lazy CDN dynamic import so main bundle carries `0 kB` Kokoro overhead, disclosed `~86 MB` quantized ONNX download, WebGPU/WASM device check, live progress, explicit opt-in card in `VoiceSettingsPanel.tsx`, automatic Browser `SpeechSynthesis` fallback). Verified baseline `.wav` audio samples remain in `docs/audio-samples/`.
- **Verification:** `typecheck` PASS (`0` errors), `vite build` PASS (main chunk `178.59 kB` gzipped, lazy `ChessBoard3D` chunk `256.88 kB` gzipped, removed 1.15 MB unused legacy PNGs), `npm audit` **`0 vulnerabilities`**, `npm test` **17/17 Node suites passed** (including `tests/v4-phase2.cjs` `5/5`), `npm run test:e2e` **9/9 Chromium E2E passed**, `11` real screenshots captured in `docs/screenshots/v4-phase2/` (`0` console errors, `0` mobile overflow at `390×844`).

---

### Vocal Chess 4.0 — Final Polish, Live Kokoro Routing & 32-Check QA Matrix *(Complete — Ready for Final Independent Review)*
- **Zero Legacy Purple Sweep:** Replaced remaining `#5b6ef5`, `#6366f1`, `#818cf8`, `#a5b4fc`, and `rgba(91, 110, 245, ...)` tokens across `tokens.css`, `v31-overrides.css`, `v32-workspace.css`, `HistoryPage.tsx`, `AssistantPage.tsx`, `DashboardPage.tsx`, and `AuthPage.tsx` (`aria-selected="true"` brass tabs + honest Google OAuth configuration note). Light-theme SVG chart text/tracks now use `var(--ds-text)` / `var(--ds-border)`.
- **Live Kokoro-82M Narration Routing (`src/voice/narrationService.ts` + `src/voice/kokoroAdapter.ts`):** When opted-in and loaded, EVERY real `announce(...)` call (moves, captures, checks, checkmate, coaching, hints, navigation) routes through `speakWithKokoro()` while preserving `vocal-chess-narration` start/end echo-guard events and seamless fallback to Browser `SpeechSynthesis`.
- **3D Studio Lighting Polish (`src/chess3d/ChessBoard3D.tsx`):** Tuned warm key sunlight (`2.25`), brass rim highlight (`1.08`), cool sky fill (`0.62`), and `<Lightformer>` softbox intensities for stronger separation on dark ebony/walnut/obsidian pieces.
- **32-Check Visual QA Matrix (`scripts/capture-v4-final-qa.mjs`):** **32 / 32 route × viewport checks passed** (`home`, `modes`, `game2d`, `game3d`, `assistant`, `history`, `settings`, `auth` × `1440×900`, `1280×720`, `768×1024`, `390×844`) — **`QA_OVERFLOW_FAILURES=[]`** (fixed `390×844` `settings` tabs/customizer wrap), **`QA_CONSOLE_ERRORS=[]`**, screenshots saved in `docs/screenshots/v4-final-qa/`.
- **Build & Tests:** `typecheck` PASS (`0` errors), `vite build` PASS (`index` `178.71 kB` gzipped; lazy `ChessBoard3D` `256.89 kB` gzipped), `npm audit` **`0 vulnerabilities`**, `npm test` **17/17 Node suites passed**, `npm run test:e2e` **9/9 Chromium E2E passed**.
- **Strict Isolation:** Production `main` (`v3.0.0`), database records, RLS policies, admin-only Preview AI, and atomic quotas remain completely untouched. Expenditure: **₹0**.

---

### Vocal Chess 4.0 — Natural Language, Voice Personalities, Distraction-Free Fullscreen & Mobile-First Update *(Complete — Preview Deployed)*
- **Intelligent Natural-Language & Relational Moves (`src/chess/relationalNlp.ts`):** Pure, UI-independent deterministic helpers resolving natural phrasings (*"move the knight next to my king"*, *"move the pawn in front of my king"*, *"knight on the kingside"*, *"rook on the a file"*). Returns `single` / `ambiguous` / `none` strictly from `chess.js` legal moves — never guesses when ambiguous or executes illegal moves. Added `isNaturalCancelMove()` (fixed repeated lead-in phrases such as *"never mind undo"*) and `explainIllegalMove()` (honest reasons for checkmate, check, own-piece occupancy, wrong turn, blocked/pinned pieces).
- **Conversational Agent Intent Routing (`src/agents/chess/`):** Added `opponent_last` target on `previous_move` and `illegal_move_reason` intent inside `types.ts`, `intentRouter.ts` (fixed apostrophe-to-space normalization for *"opponent's last move"*), and `agents.ts`.
- **Duplicate-Move Prevention (`src/Game.tsx`):** Added `lastAcceptedVoiceRef` (`1400 ms` identical final-transcript guard against the same FEN) alongside existing TTS echo guards and bounded provider retries.
- **5 Original Voice Personalities (`src/voice/voicePersonalities.ts`, `src/components/VoiceSettingsPanel.tsx`):** Added non-celebrity personas spanning male/female Indian English (`en-IN`), US English (`en-US`), and UK English (`en-GB`): *Calm Arbiter*, *Warm Coach*, *Crisp Commentator*, *Classic Analyst*, and *Patient Mentor* — applying accent, speed, pitch, verbosity, and Kokoro-82M voice mapping in one click with free Browser `SpeechSynthesis` fallback.
- **Distraction-Free Fullscreen & Mobile-First Redesign (`src/design-system/v4-fullscreen.css`, `src/Game.tsx`):** Implemented `data-fullscreen-mode="true"` (native Fullscreen API + viewport fallback), hiding icon rail, footer, PGN, learning panel, eval lines, and clipped tabs in fullscreen. Centered giant 2D/3D board with `Opponent`/`You` strips fully above the fold at `1440×900`, compact `290 px` right move ledger, `Hide Moves`/`Show Moves` toggle, and `Exit Fullscreen`. Added Normal-mode collapsible `<details className="v4-normal-extras">` wrapper, comfortable `36–40 px` touch targets, and dedicated **mobile portrait (`360×740`) & mobile landscape (`740×360`)** layouts (single unclipped scrollable landscape toolbar row).
- **Verification & Visual QA:**
  - `npm run typecheck`: PASS (`0` errors).
  - `npm run build`: PASS (`index` `181.67 kB` gzipped; lazy `ChessBoard3D` `256.89 kB` gzipped; `index.css` `20.49 kB` gzipped).
  - `npm test`: **18/18 Node suites passed** (including new `tests/v4-nlu-fs.cjs` `6/6` and updated transpiler lists across `agents.cjs`, `milestone32.cjs`, `milestone33.cjs`, `milestone4.cjs`, `v3-conversational.cjs`).
  - `npm run test:e2e`: **9/9 Chromium Playwright tests passed**.
  - `scripts/capture-fullscreen-mobile.mjs`: 6 real Chromium screenshots in `docs/screenshots/v4-nlu-fs/` — **`NLU_FS_CHECKS`: 5/5 `overflow: false`**, **`NLU_FS_ERRORS=[]`**, desktop fullscreen 2D/3D and mobile landscape toolbar visually verified unclipped.
- **Constraints & Safety:** ₹0 expenditure, `main` (`v3.0.0`) and Production (`https://vocal-chess.pages.dev`) untouched, `PUBLIC_AI_ENABLED="false"` in production. Physical microphone/echo, real Android touch device, screen-reader announcements, and live browser Kokoro-82M `~86 MB` download remain honestly listed as unverified manual checks.

---

### Vocal Chess 4.0 — Independent Live-Review Acceptance Fixes *(Complete — Preview Deployed)*
- **Hybrid Semantic NLU & Compound Question Decomposition (`src/agents/chess/semanticClassifier.ts`):** Replaced brittle anchored-regex reliance with a pure, zero-cost, UI-independent weighted concept & clause-decomposition classifier (13 chess concepts, stemming, contraction expansion, polite-move vs coaching-question gate, low-confidence clarification). Passes exact live-review compound prompt (*"I'm new to chess. Why should I bring my knights out before moving my queen, and what should I watch for on the next turn?"*) grounded strictly in live `chess.js` undeveloped pieces + tactical next-turn scan, honestly labeled `rule-based-semantic` (never misrepresented as LLM inference).
- **Compound-Before-Single Routing & Multi-Turn Assistant Memory (`src/agents/chess/intentRouter.ts`, `src/pages/AssistantPage.tsx`):** Moved compound semantic detection ahead of single-intent substring checks so a single clause (e.g. *"is my king safe"*) never swallows earlier clauses (*"rush my queen out early"*). Persisted orchestrator instance via `useRef` in `AssistantPage.tsx` so follow-ups (`"Explain that more simply"`, `"Repeat that"`) actually preserve conversation memory; replaced legacy indigo user bubble in `src/styles.css` with Atelier brass (`var(--ds-accent)`).
- **Fullscreen Non-Displacing Overlays & In-Container Mic (`src/Game.tsx`, `src/VoiceController.tsx`, `src/design-system/v4-fullscreen.css`):** Wrapped `.saved-game-banner`, `engineError`, and `webglFallbackMsg` in `.vc-fs-overlay-stack` (fixed floating overlay with `0.00 px` board displacement on Discard; bottom-docked on mobile portrait/landscape so toolbar stays 100% unobstructed). Added `.vc-fs-mic-btn` inside the fullscreen header wired via `vocal-chess-toggle-mic` / `vocal-chess-mic-state` events (visible even in native element fullscreen; keeps `VoiceController.tsx` default-only export). Tightened desktop fullscreen `--board-dim` so `You (White)` sits at `894.8 px <= 900 px`.
- **Agent & Developer Control Separation + V4.0 Branding:** Moved `Developer mode` exclusively to **Settings → System & Licenses** (live-synced via `vocal-chess-dev-mode` event), moved `LearningPracticePanel` out of the `Coach` tab into `Tools` (collapsed inside `<details>` in Normal mode), and updated the outdated `Vocal Chess 3.2` footer in `Game.tsx` to `Vocal Chess 4.0`.
- **Verification:** `npm run typecheck` PASS, `npm run build` PASS, `npm test` **19/19 Node suites PASS** (including new `tests/v4-acceptance.cjs` `6/6` and updated `tests/v3-hybrid-security.cjs`), `npm run test:e2e` **9/9 Chromium E2E PASS**, `npm audit --audit-level=moderate` **`0 vulnerabilities`**, and `scripts/verify-v4-acceptance.mjs` real DOM checks (`displacementPx: 0`, `bottomStripBottom: 894.8 px`, `micVisible: true` across desktop/landscape/portrait, `overflow: false`, `ACCEPTANCE_ERRORS=[]`).
- **Constraints:** ₹0 expenditure, `main` (`v3.0.0`) untouched, `PUBLIC_AI_ENABLED="false"` in production.

---

### Vocal Chess 4.0 — Unified Conversational Service, Choice Comparison & Real Simplification *(Complete — Preview Deployed)*
- **Shared Reusable Service (`src/agents/chess/conversationService.ts`):** Unified standalone `AssistantPage.tsx`, in-game `useChessAgents.ts` (`askCoach` + voice), and future platform reuse behind one UI-independent `ChessConversationService` wrapping persistent `SessionMemory`, `EvaluationCache`, `HybridModelService`, tool call tracking (`toolsCalled`), stale-position fingerprinting, and honest provenance labels (`rule-based-semantic`, `rule-based-deterministic`, `model-grounded`, `clarification`).
- **Fixed Root Cause of Beginner Coach Failures:** `READ_ONLY_QUERY_INTENTS` now includes `semantic_question` and `illegal_move_reason` (previously omitted from `AGENT_QUERY_INTENTS` in `useChessAgents.ts`, which caused Beginner mode `askCoach` to discard semantic answers).
- **Tradeoff, Candidate-Choice & Simplification Reasoning (`src/agents/chess/semanticClassifier.ts`, `src/agents/chess/agents.ts`):**
  - Added `material_vs_safety` (suppressing generic piece-value fallback when king attack/tempo tradeoffs are asked).
  - Added `choice_comparison` extracting concrete legal options from `"X or Y"` phrasing via `chess.js` + `resolveRelationalMove` (verified: `e4` vs `Nc3`) and scoring center control, development, line opening, and opponent forcing replies.
  - Added `simplifyForBeginner()` ensuring `"Explain that more simply"` always returns a genuinely shorter, jargon-free rewrite (never echoes prior response verbatim).
- **Normal Mode Empty Coach Tab Fixed (`src/Game.tsx`):** Hides the `Coach` tab in Normal mode (`Overview | Moves | PGN & Study` only), labels it `Access` in accessibility modes, and includes an explicit fallback notice if reached directly.
- **Honest Unseen-Question Evidence (`tests/v4-unseen-nlu.cjs`):** Both live-review failures + `"Explain that more simply"` pass cleanly offline; 4 brand-new open-ended unseen questions explicitly demonstrated the structural ceiling of rule-based semantic scoring (confirming Groq `openai/gpt-oss-20b` — already active admin-only on Preview — is the right primary model for open-ended prose).
- **Verification:** `typecheck` PASS, `vite build` PASS, `npm test` **20/20 Node suites PASS**, `npm run test:e2e` **9/9 Chromium E2E PASS**, live Preview `/api/health` (`coachConfigured: true`, `adminOnlyAi: true`, `atomicQuotaMode: supabase-rpc`), Production `/api/health` (`publicAiEnabled: false`). Expenditure: **₹0**.

---

### Vocal Chess 4.0 — Authenticated Groq Model Diagnostics, Persisted AI Mode & Unknown-Intent Routing *(Complete — Preview Deployed)*
- **Root Cause of `"AI coach request failed."` (`HTTP 502 UPSTREAM_ERROR`):** Both `functions/api/coach.ts` and `api/server.cjs` sent `max_tokens: 220` + strict `response_format: { type: "json_object" }` to reasoning model **`openai/gpt-oss-20b`** without `reasoning_effort: "low"`. Per Groq docs, reasoning tokens consume the completion budget before JSON output finishes, producing upstream `HTTP 400 json_validate_failed` (silently masked behind generic `HTTP 502 UPSTREAM_ERROR`).
- **Backend Proxy Fixes (`functions/api/coach.ts`, `functions/api/_authAndQuota.ts`, `api/server.cjs`):** Configured `reasoning_effort: "low"` + `max_completion_tokens: 768` for reasoning models, added a safe 1-shot retry without `response_format` on `400 json_validate_failed` with JSON-or-plaintext extraction, bumped client timeout to `14 s`, and returned sanitized `{ upstreamStatus, upstreamCode }` diagnostics (zero secrets/prompts leaked).
- **Persisted Shared AI Mode (`src/platform/preferences/preferencesStore.ts`, `PreferencesContext.tsx`, `useChessAgents.ts`, `AssistantPage.tsx`):** Added `aiMode: "offline" | "hybrid"` persisted in account-scoped preferences across `/game/beginner`, `/game/normal`, `/assistant`, and reloads. Wired `AssistantPage.tsx` with the same toggle, `session?.accessToken`, and live account memory.
- **Unrecognized Question Routing (`src/agents/chess/hybridIntelligence.ts`, `conversationService.ts`):** Allowed `unknown` / open-ended read-only chess questions through to the authorized model in `hybrid` mode using live verified `chess.js` + `detectAllTactics()` facts (`buildLiveBoardFactsForModel`). `ChessFactVerifier` validates all returned move tokens; moves are **never** executed from model output.
- **Accurate Diagnostics (`src/agents/core/modelProvider.ts`, `providers.ts`, `LearningPracticePanel.tsx`, `AssistantPage.tsx`):** Added `lastOutcome` (`none` | `ok` | `error`), `lastModelId`, `lastHttpStatus`, `lastErrorCode`, and `lastLatencyMs` so a healthy `/api/health` proxy is never confused with verified model inference.
- **Verification:** `typecheck` PASS, `vite build` PASS, `npm test` **21/21 Node suites PASS** (including new `tests/v4-hybrid-e2e.cjs` `4/4` and fixed `tests/v3-hybrid-security.cjs`), `npm run test:e2e` **9/9 Chromium E2E PASS**. Live authenticated admin `POST /api/coach` call requires user admin login (not executed without credentials in this session). Expenditure: **₹0**.

---

### Vocal Chess 4.0 — Final Factual Grounding, Geometry Verification & Token Usage Accounting *(Complete — Preview Deployed)*
- **Exact Board Geometry (`src/agents/chess/boardFacts.ts`):** Pure, UI-independent deterministic helpers computing exact attackers, defenders (`game.attackers(sq, color)`), legal destinations, hanging pieces, open/half-open files, pins/skewers, legal castling, and `isHypotheticalQuery()`. Automatically prioritizes squares explicitly mentioned in the user's question (`buildStructuredFactsForPrompt`).
- **Board-Claim Fact Verifier (`src/agents/chess/factVerifier.ts`):** Expanded beyond SAN tokens to deterministically reject false square-occupant claims, false defender/protector claims (*"bishop on c4 defends e4"*), false attacker claims (*"queen on h5 attacks f7"*), false undefended/hanging claims, and false open-file claims (*"the e-file is open"*). Accepts legal hypothetical moves (including flipped-turn checks for `"If you played Ng5..."`) while still rejecting illegal hypotheticals (`Qh5` blocked by knight on `f3`).
- **Separated Provenance Labels & Real Token Usage (`src/agents/chess/hybridIntelligence.ts`, `functions/api/coach.ts`, `src/pages/AssistantPage.tsx`, `src/Game.tsx`):** Distinguished **`AI guidance (openai/gpt-oss-20b) · Checked vs board facts`** from **`Rule-based semantic · Verified board facts`**. Exposed Groq's real `usage` counts (`promptTokens`, `completionTokens`, `reasoningTokens`, `totalTokens`, `retried`) on `/api/coach` responses.
- **Verification:** `typecheck` PASS, `vite build` PASS, `npm test` **22/22 Node suites PASS** (including new `tests/v4-grounding.cjs` `6/6` + updated `tests/v4-hybrid-e2e.cjs`), `npm run test:e2e` **9/9 Chromium E2E PASS**. Expenditure: **₹0**. Production `main` untouched (`publicAiEnabled: false`).

---

### Vocal Chess 4.0 — Final Reliability Fix: Unicode Hyphen Normalization & Separated Verified Facts *(Complete — Preview Deployed)*
- **Exact Bug Reproduced (`1. e4 c5` + `open d\u2011file`):** `openai/gpt-oss-20b` emitted Unicode non-breaking hyphen **`U+2011` (`‑`)**, bypassing ASCII `-` regexes and allowing the false *"open d‑file"* claim despite pawns on `d2` and `d7`.
- **Normalization & Stronger Deterministic Checks (`src/agents/chess/factVerifier.ts`):** Added `normalizeForFactCheck()` normalizing all Unicode hyphens/dashes/minus signs (`U+00AD`, `U+2010`–`U+2015`, `U+2212`, `U+FE58`, `U+FE63`, `U+FF0D`), curly quotes, NBSP, zero-width invisibles, and equivalent chess terms (`semi-open` / `half open`, `en prise`, `unguarded`, `un-defended`, `b–h file` with safe indefinite-article handling so `"open a file or diagonal"` is never misread as `a-file`). Also rejects fabricated numeric engine evals (e.g., `+2.4`, `-1.8`) when no Stockfish eval fact is supplied, and safely allows negations (*"the d-file is not open"*).
- **Deterministic Facts Separated from AI Prose (`src/agents/chess/hybridIntelligence.ts`, `conversationService.ts`, `useChessAgents.ts`, `AssistantPage.tsx`, `Game.tsx`):** Every model-guided reply now carries an explicit, independently computed `Verified board facts (chess.js):` summary line (`turn`, `in check`, `open files`, `hanging`, `legal castling`) separate from the AI-generated strategic prose.
- **Verification:** `typecheck` PASS, `vite build` PASS, `npm test` **22/22 Node suites PASS** (`tests/v4-grounding.cjs` `7/7`), `npm run test:e2e` **9/9 Chromium E2E PASS**. Expenditure: **₹0**. Production `main` untouched (`publicAiEnabled: false`).




