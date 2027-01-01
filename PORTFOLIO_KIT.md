# Vocal Chess 3.0 — Recruiter Portfolio Kit

This document provides ready-to-use portfolio materials derived strictly from verified implementation and test results.

---

## 1. Concise Resume Project Description

> **Vocal Chess 3.0** — *React 18, TypeScript, Vite, Stockfish 19.0.2 WASM, Supabase (PostgreSQL + RLS), Cloudflare Pages Functions, Python (Vosk), Playwright*
> - Architected an accessible, voice-first chess platform across 4 game modes (Visually Impaired, Physically Disabled, Beginner, Normal) and an installable offline-first PWA (`sw.js`, raster PNG icons) for **₹0 expenditure**, using local Stockfish 19.0.2 Lite Single-Threaded WASM (Web Worker + Minimax fallbacks) and honest Average Centipawn Loss (ACPL) post-game analysis.
> - Engineered a **3-tier speech pipeline** (offline Vosk WebSocket server, Browser Web Speech, hardened Groq Whisper proxy) with adaptive VAD, `85 Hz` high-pass filtering, TTS echo/deadlock protection, greeting/off-topic separation, and legal-move-constrained NLP disambiguation.
> - Built a **reusable full-stack account & Agentic AI platform** (`Auth`, `RBAC`, `RLS` across 11 tables, idempotent guest-to-account migration, owner-isolated offline sync queue, account-scoped AI memory, dedicated AI Assistant & real-data History Analytics workspaces, and Admin Console).
> - Implemented **transactional, globally atomic AI quota enforcement** via Supabase PostgreSQL RPC (`pg_advisory_xact_lock`, zero caller-overridable policy args, `set search_path = ''`, `email_confirmed_at` check, `5/hr`, `10/day`, `80/day` global, `3 RPM`/IP), Preview-only encrypted secrets, server-side `ADMIN_ONLY_AI=true`, and prompt-injection filtering; verified with **147/147 checks** (`108` Node + `5` Supabase + `8` Chromium E2E + `23` live two-account security + `3` live Preview Groq smoke tests on `openai/gpt-oss-20b`).

---

## 2. Two-Minute Recruiter Demonstration Script

1. **Opening & Accessibility (`0:00 – 0:25`):**
   - Open `http://localhost:5173`. Press `Tab` once to reveal the **Skip to main content** link; press `Enter` to move focus into `<main>`.
   - Highlight the **4 accessibility-first modes** on `/modes` (`Visually Impaired`, `Physically Disabled`, `Beginner`, `Normal`). Enter **Beginner** mode.
2. **Local Stockfish 19 WASM & Board Interaction (`0:25 – 0:55`):**
   - Click **Play Computer** — point out the **Stockfish WASM** badge (zero server cost, runs in an isolated Web Worker).
   - Play `e2 → e4` via click or arrow keys (`Home`/`End`/`PageUp`/`PageDown` jump edges). Watch Stockfish respond legally. Toggle **Side: Black** to show automatic board flip.
3. **Tool-Grounded Agentic AI & Memory (`0:55 – 1:30`):**
   - In the Coach panel, ask: *"What happened in my previous move?"* → then *"Explain it more simply."* → then *"What about my knight?"* → then *"Based on my previous games, what should I practice today?"*
   - Point out that every fact comes from validated `chess.js`, Stockfish, or minimized `LearningProfile` tools — and when zero games are analyzed, the coach honestly says so instead of fabricating statistics.
4. **Practice Drill, Underpromotion & Security (`1:30 – 2:00`):**
   - Click **Start Practice**, reveal **Hint 1**, and solve `Qh4#`.
   - Paste `[SetUp "1"]\n[FEN "4k3/P7/8/8/8/8/8/4K3 w - - 0 1"]\n\n*` into PGN import, move `a7 → a8`, and choose **Knight** inside the keyboard-trapped `PromotionDialog`.
   - Briefly mention `api/server.cjs`, `functions/api/`, `THIRD_PARTY_NOTICES.md`, and run `npm test` to show automated verification.

---

## 3. Technical Interview Questions & Answers

**Q1: Why use a deterministic tool-grounded agent architecture instead of sending every user message straight to an LLM?**  
*A:* Chess rules and evaluations require exactness. An LLM guessing legal moves or centipawn swings hallucinates easily and costs latency/quota. Routing through `ChessIntentRouter` → `chess.js` / Stockfish WASM / `get_learning_summary` ensures 100% deterministic grounding offline at \$0. Optional online LLM phrasing (`POST /api/coach`) is strictly opt-in, receives minimized scrubbed facts only, and passes `ChessFactVerifier` — falling back to deterministic responses on any unsupported move or failure.

**Q2: Why did you choose Stockfish 19.0.2 Lite Single-Threaded WASM over the multi-threaded build?**  
*A:* Multi-threaded WASM requires `SharedArrayBuffer`, which mandates strict `COOP`/`COEP` headers that complicate static hosting and third-party compatibility. The lite single-threaded build (`~1.8 MB`) runs cleanly on Cloudflare Pages, Vercel, and GitHub Pages inside an isolated Web Worker, keeps the UI responsive, and includes `Copying.txt` for GPL-3.0 compliance.

**Q3: How do you prevent voice recognition from executing the app's own TTS narration or accidental destructive commands?**  
*A:* Three layers: (1) `speech.ts` tags every utterance with a monotonic ID, cancels stale speech, fires `vocal-chess-narration` events, enforces a `550 ms` post-TTS acoustic tail cooldown, and caps stuck browsers with a `20 s` anti-deadlock timeout; (2) `nlp.ts` only auto-executes unambiguous legal moves from `chess.js` and asks clarification on conflicts; (3) destructive commands (`restart`, `undo`, `home`, `modes`) require an explicit confirmation turn before mutating state.

**Q4: How did you handle the `"to"` vs `"2"` speech recognition ambiguity?**  
*A:* A naive regex turning `"to"` into `"2"` corrupted commands like `"e to e5"` into `"e2 e5"`. I implemented context-aware normalization that preserves `"to"` as a preposition in `<file> to <square>` and `"from <file> to <square>"`, while still recovering spoken rank `"2"` when unambiguous (e.g., `"pawn to e to"`, `"e to to e4"`). Regression tests in `tests/run-tests.cjs` lock this behavior down.

**Q5: How do you handle secret security and abuse protection on a free-tier public deployment?**  
*A:* Keys never enter `src/`, `VITE_*`, or browser bundles. Production holds **0** secrets (`PUBLIC_AI_ENABLED="false"`). Preview-only secrets are scoped via Cloudflare Pages `deployment_configs.preview.env_vars` (`secret_text`), gated by Supabase JWT + `email_confirmed_at` + server-side `user_roles.role='admin'`, and backed by a zero-parameter PostgreSQL `SECURITY DEFINER` RPC (`set search_path = ''`, locked `public.ai_quota_policy` singleton, `pg_advisory_xact_lock`, fixed UTC windows). Unsafe model responses (`HTTP 502` on prompt injection, `leakedKeyPattern=false`) fall back silently in `hybridIntelligence.ts` to deterministic verified chess explanations. During live rollout we also caught and fixed a classic PostgreSQL bug (`pg_catalog.greatest` → SQL keyword `greatest`, `ERROR 42883`) and eliminated a 6-arg caller-override vulnerability before production release.

---

## 4. Original Implementation vs. Third-Party Technologies

| Category | Original Work | Third-Party Libraries / Assets |
|---|---|---|
| Core App & UI | 4 accessible modes, persistent voice bar, `PromotionDialog`, `ConfirmDialog`, `LearningPracticePanel`, styles & layout | React 18, React Router 7, Vite 6, TypeScript 5.6 |
| Chess Engine Integration | `EngineManager`, `StockfishProvider` (UCI queue/cancel/recovery), `minimax.worker.ts`, `analysis.ts` (CPL), `tactics.ts` | `stockfish@19.0.2` (GPL-3.0, unmodified), `chess.js` (BSD-2-Clause) |
| Voice Pipeline | `audioVad.ts`, `speech.ts`, `VoiceController.tsx`, `nlp.ts`, `handsFreeCommands.ts`, `voiceAssistance.ts`, Vosk grammar sync | Python `vosk` + `websockets`, `vosk-model-small-en-in-0.4`, Browser Web Speech API, Groq Whisper (optional proxy) |
| Agentic AI & Learning | `src/agents/core/*`, `src/agents/chess/*`, `src/learning/*`, `tests/*` | Optional Groq `openai/gpt-oss-20b` (opt-in proxy only) |
| Security & Hosting | `api/server.cjs`, `functions/api/*`, `wrangler.toml`, `public/_headers`, `scripts/start-all.cjs` | Express 5, `multer`, `dotenv`, Cloudflare Pages Functions, Playwright `1.66.1` |

---

## 5. Physical Hardware & Manual Screen-Reader Verification Checklist

*(These items require human hardware/assistive technology and are NOT claimed as automatically verified.)*

- [ ] **Built-in laptop microphone (no earphones):** Start `npm start`, enter Beginner mode, press `Ctrl+M`, say `"pawn to e4"`, `"knight to f3"`, `"e to e5"`, `"horse takes d5"` (when legal). Confirm background fan noise does not trigger false commands.
- [ ] **Speaker TTS echo defense:** With laptop speakers ON and `Announce every move` enabled, make a move and confirm spoken narration does **not** trigger a follow-up voice move.
- [ ] **NVDA / JAWS / VoiceOver audit:**
  - Verify `.skip-link` announces and focuses `<main id="main-content">`.
  - Verify chessboard squares announce coordinates, piece, color, check state, and legal destination status.
  - Verify `PromotionDialog` and `ConfirmDialog` trap focus, announce labels, and restore focus on `Escape`.
  - Verify `aria-live="polite"` updates for move status, voice provider changes, and coach replies.
- [ ] **HTTPS Microphone check (after approved deployment):** Confirm `getUserMedia` permission prompt and Browser Speech work over the live `https://*.pages.dev` URL.
