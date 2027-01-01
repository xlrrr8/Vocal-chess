# Vocal Chess

**Production V3 (`main`, ₹0):** [https://vocal-chess.pages.dev](https://vocal-chess.pages.dev) · **V3 Preview (`vocal-chess-v3`, ₹0):** [https://vocal-chess-v3.vocal-chess.pages.dev](https://vocal-chess-v3.vocal-chess.pages.dev) *(Stockfish 19.0.2 WASM, all 4 modes, Supabase Auth + RLS cloud sync, installable PWA, transactional atomic AI quota guard, deterministic + hybrid agentic coaching; `PUBLIC_AI_ENABLED=false` and `ADMIN_ONLY_AI=true` by default so zero cloud API quota is exposed.)*

An accessible, voice-first chess platform powered by **Stockfish 19.0.2 WASM**, a **3-tier speech pipeline** (offline Vosk, Browser Web Speech, and hardened Groq Whisper proxy), **Supabase Free-Tier Auth/PostgreSQL with Row Level Security**, an **installable offline-first PWA**, and a **reusable, tool-grounded Agentic AI architecture** — designed and verified for **₹0 initial expenditure**.

---

## V4 release candidate (isolated development branch)

The V4 preview adds 3D/2D gameplay, seven board themes and piece styles, custom camera presets, an account workspace, and optional Kokoro neural narration. This release candidate builds on commit `8ac39a2` and strengthens:

- Cancellable neural narration, audible-playback status, and browser fallback; no model download without an explicit opt-in.
- Readable board-first desktop and mobile layouts, accessible 2D defaults, and game-state-preserving 2D/3D switching.
- Guest/account-scoped local saves, learning history, preferences, and assistant context. Existing Supabase policies and remote AI authorization are unchanged.
- Offline initial app shell and Stockfish asset precaching; API/authenticated responses are never cached.

Production and the existing V4 preview are not modified by this branch. Physical microphone/echo, screen-reader, real-device GPU, real neural voice playback, and deployed authenticated sync still require device/live verification. See the development tracker for test results and limitations.

---

## Highlights

- **4 Accessibility-First Game Modes:** Visually Impaired, Physically Disabled (hands-free), Beginner (coach + legal highlights), and Normal.
- **Strong Local Chess Intelligence:** Pinned **Stockfish 19.0.2 Lite Single-Threaded WASM** (`~1.8 MB`, GPL-3.0, zero COOP/COEP headers) in an isolated Web Worker with Minimax Worker + Sync fallbacks, MultiPV candidate comparison, and honest **Average Centipawn Loss (ACPL)** analysis (no invented accuracy percentages).
- **Vocal Chess 3.0 Account Platform:** Supabase Free-Tier Auth + PostgreSQL (`11` RLS-protected tables + transactional atomic quota migration `002_atomic_ai_quota.sql`), PBKDF2-SHA256 local fallback mode, RBAC (`guest` / `user` / `coach` / `admin`), idempotent guest-to-account migration, owner-isolated offline sync queue, account-scoped AI memory, **Export My Data (JSON)**, and `ConfirmDialog`-protected data clearing.
- **Professional Workspace UI & Installable PWA:** Responsive `AppShell` sidebar linking Home, Play Modes, Dashboard, dedicated **AI Chess Assistant** (`/#/assistant`), **History & Real-Data Analytics** (`/#/history`), and Admin Console (`/#/admin` with live AI quota monitor). Includes raster PNG icons (`192×192`, `512×512`, `180×180`), `manifest.webmanifest`, and safe `sw.js` (`vocal-chess-v3-static-2`, never caching `/api/`, `/auth/`, or `/rest/`).
- **Reusable Agentic AI Core:** Domain-agnostic `src/agents/core/` (orchestrator, registries, memory, bounded collaboration, prompt guard, hybrid model service) separated cleanly from chess-specific agents, 7 read-only tools, greeting/off-topic separation, and fact verification.
- **Security Hardened:** Server-side `GROQ_API_KEY` isolation behind `api/server.cjs` and Cloudflare Pages Functions (`functions/api/*`), transactional PostgreSQL RPC quota leases (`pg_advisory_xact_lock`, `5/hr`, `10/day`, `80/day` global, `3 RPM`/IP), `ADMIN_ONLY_AI=true` + `PUBLIC_AI_ENABLED=false` kill switch, and **0** secret leaks.
- **Verified Quality:** **147/147 verified checks passing** (`108` Node unit/security/quota/hybrid/PWA/integration across 13 suites + `5` live Supabase Auth/RLS tests + `8` real Chromium Playwright E2E tests + `23` live authenticated two-account Supabase security tests + `3` live Preview admin-only Groq smoke tests on `openai/gpt-oss-20b`). See [RELEASE_AND_ROLLBACK_PLAN.md](RELEASE_AND_ROLLBACK_PLAN.md) for promotion, `<60s` rollback, and org-wide free-tier budget details.

---

## Screenshots (Actual Application Captures)

| AI Chess Assistant (`/#/assistant`) | History & Analytics (`/#/history`) |
|---|---|
| ![Vocal Chess 3.0 AI Chess Assistant](docs/screenshots/v3-assistant.png) | ![Vocal Chess 3.0 History and Analytics](docs/screenshots/v3-history.png) |

| Account Auth (`/#/auth`, Supabase) | Mobile AppShell (`390×844`) |
|---|---|
| ![Vocal Chess 3.0 Auth Page](docs/screenshots/v3-auth.png) | ![Vocal Chess 3.0 Mobile Assistant](docs/screenshots/v3-mobile-assistant.png) |

| Home Page | Beginner Mode (Stockfish WASM + Coach) |
|---|---|
| ![Vocal Chess Home Page](docs/screenshots/home.png) | ![Beginner Mode with Stockfish WASM and Chess Coach](docs/screenshots/beginner-game.png) |

---

## System Architecture

```mermaid
flowchart TB
    User["User (Voice / Keyboard / Mouse / Touch)"] --> UI["React 18 + TypeScript SPA\n(4 Modes · Accessible Board · Dialogs)"]

    subgraph Speech["3-Tier Speech Pipeline (Persistent Shell)"]
        direction LR
        Vosk["1. Offline Vosk WS\n(127.0.0.1:3002 · Local Python)"]
        WebSpeech["2. Browser SpeechRecognition\n(HTTPS / Localhost)"]
        GroqSTT["3. Groq Whisper Proxy\n(/api/transcribe)"]
    end

    UI <--> Speech
    UI --> NLP["Legal-Move-Constrained NLP\n(src/nlp.ts + chess.js)"]
    UI --> Agents["Agent Orchestrator\n(src/agents/core/)"]

    subgraph ChessAgents["Chess Agents & 7 Read-Only Tools"]
        direction LR
        GP["gameplay-agent"]
        AN["analysis-agent"]
        CO["coaching-agent"]
        AC["accessibility-agent"]
        FV["ChessFactVerifier"]
    end

    Agents --> ChessAgents
    Agents --> Learn["LearningProfile\n(localStorage · Zero PII)"]
    AN --> Engine["EngineManager\n(Stockfish 19 WASM -> Minimax Worker -> Sync)"]
    CO -. "Optional Opt-In\n(OFF by default)" .-> Hybrid["POST /api/coach\n(openai/gpt-oss-20b · Verified Facts Only)"]
    GroqSTT --> Express["Hardened Express 5 Proxy\n(api/server.cjs · 127.0.0.1:3001)"]
    Hybrid --> Express
```

---

## Technology Stack

| Layer | Technology | Why It Was Chosen |
|---|---|---|
| Frontend | React 18, TypeScript 5.6, Vite 6, React Router 7 | Fast SPA builds, strict typing, `HashRouter` static-host compatibility |
| Chess Rules | `chess.js` 1.0 | Deterministic legality, PGN parsing, FEN validation, move generation |
| Chess Engine | `stockfish@19.0.2` (Lite Single-Threaded WASM) + Minimax fallback | Strong local analysis without COOP/COEP headers or server costs |
| Offline Speech | Python `vosk` + `websockets` (`vosk-model-small-en-in-0.4`) | Zero-internet local recognition with compact synced chess grammar |
| Backend Proxy | Express 5 + `multer` + `dotenv` (`api/server.cjs`) | Secret isolation, MIME/magic-byte validation, rate limits, timeouts |
| Cloud Edge Proxy | Cloudflare Pages + Functions (`wrangler.toml`, `functions/api/*`) | Free-tier HTTPS hosting, WASM headers (`public/_headers`), KV-ready daily budgets |
| Testing | Node `node:test`, Playwright `1.66.1` (Chromium) | Zero-dependency unit/integration/edge tests + real browser WASM E2E verification |

---

## Agentic AI Workflow

All domain facts come strictly from validated `chess.js`, Stockfish WASM, or minimized `LearningProfile` tool outputs — **never** invented by an LLM.

1. **Intent Routing (`ChessIntentRouter`):** Routes exact chess moves, controls, board queries, tactical scans, contextual follow-ups (`"Why?"`, `"Explain it more simply."`, `"What about my knight?"`), and conversational coaching questions (`"Is there a safer way to protect my king?"`, `"Based on my previous games, what should I practice today?"`).
2. **Bounded Tool Execution (`src/agents/chess/chessTools.ts`):** 7 read-only tools including `get_position_summary`, `detect_threats_and_tactics`, `get_piece_status`, `explain_move_facts`, FEN-cached `evaluate_position` (with `MultiPV`), `query_board`, and restricted `get_learning_summary` (no raw FENs, timestamps, or PII).
3. **Bounded Collaboration:** `coaching-agent` can delegate threat inspection to `analysis-agent` via `orchestrator.collaborate()` (`maxCollaborationDepth = 2`, visited-agent cycle guard, full execution traces).
4. **Optional Hybrid Phrasing (OFF by default):** When explicitly enabled, `HybridModelService` calls `POST /api/coach` (`openai/gpt-oss-20b` free tier) with scrubbed, minimized facts. `ChessFactVerifier` rejects any ungrounded or illegal SAN move and transparently falls back to deterministic explanations.

---

## Accessibility Features

- **Skip Navigation & Landmarks:** Skip-to-main-content link (`.skip-link`) targeting `<main id="main-content">` across `HomePage`, `ModeSelection`, and `Game`.
- **Keyboard Operation:**
  - `Ctrl+M` toggles microphone recording globally (safely ignored inside `input`/`textarea`/`select`/`contentEditable`).
  - Chessboard navigation: `Arrow` keys, `Home`/`End` (rank edges), `PageUp`/`PageDown` (column edges), `Enter`/`Space` (select/move), `Escape` (clear selection). All keys respect board orientation (`White` or `Black`).
  - Focus-trapped `PromotionDialog` (Queen, Rook, Bishop, Knight underpromotion + `Escape` cancel) and `ConfirmDialog` (replacing native `window.confirm()`).
- **Audio & Voice Safety:** `85 Hz` high-pass filter, adaptive VAD, browser `echoCancellation`/`noiseSuppression`/`autoGainControl`, TTS utterance ID tracking, `550 ms` acoustic tail cooldown, and `20 s` anti-deadlock cap.
- **Visual & Motion Accessibility:** Improved piece/coordinate/footer contrast, `:focus-visible` outlines, `@media (forced-colors: active)` fallback for gradient titles, and `@media (prefers-reduced-motion: reduce)` support.

> **Verification Note:** Keyboard navigation, skip links, landmarks, focus traps, and underpromotion are verified in Chromium E2E tests. A manual audit with screen readers (NVDA/JAWS/VoiceOver) and physical laptop mic/speaker echo testing remain pending before claiming formal WCAG conformance.

---

## Actual Implemented Capabilities vs. Known Limitations

### Implemented & Verified
- All 4 game modes, Play as White/Black with board flip, 4 difficulty levels (`easy`/`medium`/`hard`/`expert`).
- Stockfish 19.0.2 WASM Web Worker + Minimax Worker/Sync fallback + real CPL post-game analysis with cancellation.
- Auto-save/restore (`localStorage`), PGN import/export (`100 KB` limit), `PromotionDialog`, `ConfirmDialog`.
- Reusable `src/agents/core/`, 4 chess agents, 7 read-only tools, MultiPV comparison, pin/skewer/fork/discovered-attack/hanging detection, bounded collaboration, and `LearningProfile` + practice generator.
- Hardened Express `/api/transcribe` + `/api/coach` proxy, prompt-injection/PII scrubbing, and **offline-first** deterministic fallback.

### Known Limitations (Honest Disclosure)
- **Physical microphone & speaker-echo testing:** Automated tests use mocked/WS audio. Real laptop built-in microphone accuracy with speaker TTS enabled has not been verified automatically.
- **Live Groq `/api/coach` smoke test:** Safety, grounding, and injection rejection are verified with mocked remote responses (`tests/milestone33.cjs`). Live requests via [`scripts/smoke-coach.cjs`](scripts/smoke-coach.cjs) (`<= 3` free-tier calls) are gated behind `--confirm-live` pending explicit approval.
- **Vosk is local-only:** Hosted free-tier deployments use Browser Web Speech (HTTPS) + optional serverless `/api/transcribe` rather than persistent Python WebSockets. See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).
- **Deterministic coaching is structured, not hallucination-free generative prose:** While factual moves/evals come directly from `chess.js`/Stockfish, phrasing follows vetted rules and templates when online AI is disabled.
- **Hardware constraint on local LLMs:** Target laptop (`7.9 GB` RAM, `11.2 GB` free disk) is not suitable for local Ollama/WebLLM; offline deterministic agents + opt-in cloud proxy are recommended.

---

## Installation & Quick Start (Windows `cmd`)

### Prerequisites
- Node.js `>= 20` (tested on `v22.16.0`)
- Optional for offline Vosk: Python `>= 3.10` with `pip install -r voice-server/requirements.txt` and `vosk-model-small-en-in-0.4` model directory
- Optional for Groq proxy: copy `.env.example` to `.env` and set `GROQ_API_KEY` (never use a `VITE_` prefix)

```cmd
cd /d "c:\Users\Vikas\Desktop\Projects\voice-chess - Copy\voice-chess - Copy"
npm install
npm start
```

`npm start` launches:
1. Express API proxy — `http://127.0.0.1:3001/api/health`
2. Offline Vosk WebSocket server — `ws://127.0.0.1:3002` *(auto-skipped cleanly if Python/model unavailable)*
3. Vite React frontend — `http://localhost:5173`

### Scripts Reference

| Command | Purpose |
|---|---|
| `npm start` | Start Frontend (`5173`), API Proxy (`3001`), and Vosk (`3002`) with readiness checks |
| `npm run dev:all` | Start Frontend + API Proxy only |
| `npm run typecheck` | Strict TypeScript check (`tsc --noEmit`) |
| `npm run build` | Production build into `dist/` (auto-copies Stockfish WASM + `Copying.txt`) |
| `npm test` | Run all 8 Node unit/integration/Stockfish test suites |
| `npm run test:e2e` | Run all 6 Playwright Chromium E2E tests against `vite preview` |
| `node scripts/smoke-coach.cjs --confirm-live` | Approval-gated live Groq check (hard-capped at 3 requests) |

For fresh Playwright setup: `npx playwright install chromium`.

---

## Verified Testing Results (Milestone 5)

| Suite | Command | Result |
|---|---|---|
| Voice / NLP / VAD / Modes / Coach | `npm run test:voice` | **21 / 21 passed** |
| Engine Manager / UCI / CPL / Persistence / PGN | `npm run test:milestone2` | **13 / 13 passed** |
| Live Stockfish 19.0.2 WASM & GPL Assets | `npm run test:stockfish` | **3 / 3 passed** |
| Agent Core / 4 Agents / Cache / Fact Verifier | `npm run test:agents` | **7 / 7 passed** |
| Tactics / Fillers / Vosk Sync / Learning / Collab | `npm run test:milestone32` | **10 / 10 passed** |
| Prompt Guard / Privacy / Grounding / Fallback *(mocked)* | `npm run test:milestone33` | **10 / 10 passed** |
| Learning Tool / Coaching Honesty / Underpromotion / A11y | `npm run test:milestone4` | **8 / 8 passed** |
| Cloudflare Pages Functions (`coach`, `transcribe`, `health`) | `npm run test:edge` | **5 / 5 passed** |
| Live Express Proxy (`/api/transcribe` + `/api/coach`) + Vosk WS | `npm run test:integration` | **4 / 4 passed** |
| Real Chromium E2E (All 4 Modes, WASM, PGN, A11y, Mobile) | `npm run test:e2e` | **6 / 6 passed** |
| **Total Automated Tests** | — | **87 / 87 passed** |

- `npm run typecheck`: **0 errors**
- `npm run build`: **0 errors** (`84` modules transformed)
- `npm audit`: **0 vulnerabilities**
- Working-tree secret scan (`78` files): **0 leaked keys, 0 `gsk_` hits, 0 `VITE_GROQ_API_KEY` code hits**
- **Git History Security Advisory:** An old GitHub Pages build artifact commit (`e125c61:assets/index-Y-3RXKgb.js`) on **`origin/gh-pages` only** (NOT an ancestor of `main` or `vocal-chess-v2`) contains a rotated historical `gsk_` string (does **not** match current `.env`). Revoke it if still active and delete `origin/gh-pages` before public promotion. `main` and `vocal-chess-v2` reachable history have **0** secret-pattern hits.

---

## Recruiter Demonstration Sequence (2–3 Minutes)

1. **Accessibility & Navigation (`30 s`):** Open `http://localhost:5173`, press `Tab` to show the **Skip to main content** link, press `Enter` to focus `<main>`, navigate to `/modes`, and enter **Beginner** mode.
2. **Stockfish WASM & Flip (`30 s`):** Click **Play Computer**, note the **Stockfish WASM** badge, play `e2 -> e4` (via click, arrows, or voice `Ctrl+M`), watch Stockfish reply, then flip **Side: Black**.
3. **Agentic Coaching & Contextual Memory (`45 s`):** Ask *"What happened in my previous move?"*, then *"Explain it more simply."*, *"What about my knight?"*, and *"Based on my previous games, what should I practice today?"* (shows honest zero-history reply until games are analyzed).
4. **Practice & Underpromotion (`30 s`):** Click **Start Practice**, reveal **Hint 1**, solve `Qh4#`. Paste `[SetUp "1"]\n[FEN "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"]\n\n*` into PGN import, move `a7 -> a8`, and choose **Knight** in the accessible `PromotionDialog`.
5. **Security & Testing (`15 s`):** Show `api/server.cjs` validation, `THIRD_PARTY_NOTICES.md`, and run `npm test` (`76/76` Node tests in seconds).

---

## Reusable Architecture for AI Learning & Career Development Ecosystem

| Vocal Chess 2.0 Module | Career & Learning Platform Equivalent |
|---|---|
| `src/agents/core/orchestrator.ts` & `registry.ts` | Multi-agent task orchestrator for resume, interview, and study-plan tutors |
| `src/agents/core/promptGuard.ts` & `providers.ts` | Reusable PII/injection scrubber, token budgets, and offline-first LLM router |
| `src/agents/core/memory.ts` | Bounded conversational session memory for follow-ups (*"Why?"*, *"Simpler"*) |
| `src/learning/learningProfile.ts` | Local-first, versioned learner skill-gap profile (zero unnecessary PII) |
| `src/learning/practiceGenerator.ts` | Adaptive micro-drill generator built from verified user mistakes |
| `src/VoiceController.tsx` + `src/audioVad.ts` + `src/speech.ts` | Persistent voice session shell for mock interviews & hands-free learning |
| `src/components/ConfirmDialog.tsx` | Accessible, keyboard-trapped confirmation dialogs across web apps |
| `api/server.cjs` | Hardened server-side AI/STT proxy with strict validation and daily caps |

---

## Third-Party Licensing, Portfolio & Reuse Docs

- **Portfolio Kit (Demo Script, Resume Summary, Interview Q&A, Manual Checklist):** [PORTFOLIO_KIT.md](PORTFOLIO_KIT.md)
- **Career Ecosystem Extraction & Reuse Plan (10 Components):** [CAREER_ECOSYSTEM_REUSE.md](CAREER_ECOSYSTEM_REUSE.md)
- **Stockfish 19.0.2 (GPL-3.0):** See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `public/stockfish/Copying.txt` (`dist/stockfish/Copying.txt` after build). Vocal Chess itself is **not** relicensed by this notice.
- **Deployment Config & Guide:** [`wrangler.toml`](wrangler.toml), [`public/_headers`](public/_headers), [`functions/api/`](functions/api/), and [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) (Cloudflare Pages + Workers recommended free tier; not deployed yet).
- **Design Docs:** [DEVELOPMENT_TRACKER.md](DEVELOPMENT_TRACKER.md), [MILESTONE_3_DESIGN.md](MILESTONE_3_DESIGN.md), [MILESTONE_3_3_DESIGN.md](MILESTONE_3_3_DESIGN.md).
