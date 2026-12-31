# Milestone 3 Technical Design: Agentic AI Intelligence Layer

> **Status:** Design Blueprint Only — **Not yet implemented.**  
> **Constraint:** Zero initial expenditure ($0 paid services), deterministic tool grounding, reusable across Vocal Chess and the future AI Personalized Learning & Career Development Ecosystem.

---

## 1. Architectural Principles

1. **Deterministic Core First, LLM Optional:** Every chess rule, legal move, evaluation, mate score, and tactical motif is computed deterministically by `chess.js` + `Stockfish 19 WASM` + rule detectors. Any LLM narrator may **only explain verified tool outputs** — never invent legal moves or evaluations.
2. **UI-Independent Contracts:** All agents operate over the typed contracts in `src/engine/agentInterfaces.ts` (`AgentToolResult`, `ChessToolDefinition`, `PositionSummary`, `CoachingContext`, `AgentToolRegistry`). React components consume structured outputs via hooks.
3. **Human-in-the-Loop Safety:** Read-only queries execute immediately. State-mutating actions (moving a piece, undoing, resetting, importing PGN) require unambiguous deterministic match or explicit user confirmation.
4. **Zero-Cost Local-First Execution:** Works 100% offline with deterministic templates. Optional free LLM narration plugs in via an adapter:
   - **Local Dev/Desktop:** Ollama (`llama3.2:3b` / `qwen2.5:3b` at `127.0.0.1:11434`)
   - **In-Browser WebGPU:** WebLLM (no backend required on capable hardware)
   - **Cloud Free Tier:** Server-side `/api/coach` proxy (Groq / Gemini free tier) with strict per-IP rate limiting and prompt grounding.

---

## 2. System Topology

```text
User Input (Voice Transcript / Text Chat / UI Action / Game Event)
                            │
                            ▼
            ┌───────────────────────────────┐
            │   Intent Router (Tiered)      │
            │  1. Exact safety/control      │
            │  2. Coach/assistance/move NLP │
            │  3. Optional LLM classifier*  │
            └───────────────┬───────────────┘
                            │ Structured Intent
      ┌──────────────┬──────┴───────┬───────────────┬──────────────┐
      ▼              ▼              ▼               ▼              ▼
┌───────────┐ ┌────────────┐ ┌────────────┐ ┌─────────────┐ ┌──────────────┐
│ Gameplay  │ │  Analysis  │ │  Coaching  │ │Accessibility│ │   Context &  │
│   Agent   │ │   Agent    │ │   Agent    │ │    Agent    │ │ Memory Store │
└─────┬─────┘ └──────┬─────┘ └──────┬─────┘ └──────┬──────┘ └──────┬───────┘
      └──────────────┴──────┬───────┴──────────────┴───────────────┘
                            ▼
            ┌───────────────────────────────┐
            │   Deterministic Tool Layer    │
            │  • chess.js legality/history  │
            │  • Stockfish 19 WASM Worker   │
            │  • Tactical motif detector    │
            │  • Persistence / PGN store    │
            └───────────────┬───────────────┘
                            ▼
            ┌───────────────────────────────┐
            │   Grounded Response Composer  │
            │  (Templates default | LLM*)   │
            └───────────────┬───────────────┘
                            ▼
        UI State  +  TTS Narration (speech.ts)  +  Board Highlights
```

*\*Optional pluggable adapter; disabled when offline or when no LLM endpoint is configured.*

---

## 3. Core Modules & Responsibilities

### 3.1 Intent Recognition & Routing (`src/agents/intentRouter.ts`)
Consolidates the currently fragmented parsers (`handsFreeCommands.ts`, `beginnerCoach.ts`, `voiceAssistance.ts`, `nlp.ts`) into a single deterministic, ordered pipeline returning a discriminated union:

```ts
type RoutedIntent =
  | { kind: "confirmation"; decision: "yes" | "no" }
  | { kind: "control"; action: Control }
  | { kind: "coach"; command: CoachCommand }
  | { kind: "assistance"; query: AssistanceQuery }
  | { kind: "move"; result: NLPResult }
  | { kind: "ambiguous_intent"; options: RoutedIntent[] }
  | { kind: "unknown"; raw: string };
```

- **Priority order:** Pending confirmations -> exact destructive/game controls -> read-only coach/assistance queries -> legal-move NLP -> optional LLM intent classification (never bypassing legal confirmation!).
- **Telemetry (local only):** Tracks unrecognized phrases locally (opt-in) to grow regression tests.

### 3.2 Gameplay Agent (`src/agents/gameplayAgent.ts`)
- Owns move execution validation, ambiguity resolution loops, turn gating, opponent selection (`human` vs `Stockfish` skill level), and color switching.
- Coordinates cleanly with the Web Worker engine so voice commands (`"undo"`, `"pause"`, `"what is on e4"`, `"help"`) remain **immediately responsive during engine search**.
- Optionally enables **Socratic blunder interception** in Beginner mode (pauses a move if Stockfish detects `CPL > 250` and asks the player to reconsider before committing).

### 3.3 Chess Analysis Agent (`src/agents/analysisAgent.ts`)
- Builds on `src/engine/analysis.ts` and `StockfishWasmProvider`.
- Adds:
  - **Multi-PV comparison** (`MultiPV 3`) to distinguish *"only winning move"* from *"multiple fine options"*.
  - **Deterministic tactical motif detection** (forks, pins, skewers, hanging pieces, back-rank mates, discovered attacks) using `chess.js` attack maps + PV verification.
  - **Phase segmentation** (opening / middlegame / endgame) based on remaining non-pawn material.
  - **Structured JSON report** ready for both UI cards and concise spoken summaries.

### 3.4 Personalized Coaching Agent (`src/agents/coachingAgent.ts`)
- Adapts explanations to the user's mode and rolling skill profile:
  - **Beginner:** Plain-language concepts, step-by-step check/threat awareness, gentle hints before revealing the best move.
  - **Improving / Intermediate:** Tactical motif names, candidate-move comparisons, opening principles, positional trade-offs.
- **Micro-Drill Generator:** Extracts the user's own blunders/missed tactics from saved games into interactive *"Find the better move"* puzzles stored in `localStorage`/IndexedDB.
- **Mistake-Pattern Tracker:** Aggregates recurring weaknesses (e.g., `hanging_piece`, `missed_mate`, `delayed_castling`, `fork_blindness`) locally across sessions.

### 3.5 Accessibility Assistance Agent (`src/agents/accessibilityAgent.ts`)
- Tailors **verbosity and modality** per game mode:
  - **Visually Impaired:** Spatial board sweeps (by rank, file, or quadrant), threat summaries (*"Black bishop on c5 attacks f2"*), concise spoken ACPL/key-moment recaps after games.
  - **Physically Disabled:** Minimal-utterance command flows, confirmation recovery, undo/reset safety checks, adaptive silence pacing so users who speak slowly are never cut off.
- Ensures TTS narration never blocks urgent control interrupts (`"stop"`, `"pause"`, `"cancel"`).

### 3.6 Context & Memory Management (`src/agents/memoryStore.ts`)
- **Working Memory (session):** Active FEN, last `N` moves, pending confirmation/ambiguity state, recent coach exchanges (bounded ring buffer, e.g., 20 turns).
- **Episodic Memory (localStorage/IndexedDB):** Recent completed game PGNs, ACPL trend over time, saved micro-drills.
- **Learner Profile:** Preferred mode, color, engine difficulty, speech locale/rate, verbosity tier, top recurring mistake categories.
- **Privacy Guarantee:** 100% local by default; zero PII uploaded to external APIs. Clear *"Reset Learning Data"* action.

### 3.7 Tool-Grounded Response Composer (`src/agents/responseComposer.ts`)
- Strict grounding contract:
  1. Execute deterministic tool(s) -> collect `AgentToolResult.groundedFacts[]`.
  2. Default path renders concise, accurate **template output** from `groundedFacts`.
  3. Optional LLM path receives **only** structured tool JSON + strict system instruction: *"Use only the provided facts and legal SAN moves. Do not invent moves, evaluations, or claims. Return <= 3 sentences."*
  4. **Post-generation verifier:** Extracts any SAN/UCI tokens mentioned in LLM output and verifies they exist in the provided legal moves / PV facts; on mismatch or timeout, automatically falls back to the deterministic template!

---

## 4. Reusable Architecture for the Future AI Learning & Career Development Ecosystem

The core pattern intentionally separates **domain logic (chess)** from **platform primitives (voice, routing, memory, grounded tutoring)**:

| Reusable Package | Responsibilities | Career Platform Reuse |
|---|---|---|
| `core/voice-session` | Persistent cross-route mic bar, `SttProvider` ladder (Vosk / Browser / Whisper WASM / Proxy), adaptive VAD (`audioVad.ts`), echo-guarded TTS (`speech.ts`) | Hands-free voice mock interviews, spoken Q&A practice, accessibility-first study companion |
| `core/intent-router` | Priority-ordered deterministic parser, confirmation/disambiguation state machine, safe action gating | Safe voice commands across study workspace, resume editor, and interview controls |
| `core/agent-runtime` | `ToolDefinition`, `ToolResult`, bounded memory store, grounded prompt composer, output fact verifier, pluggable LLM adapter (Ollama / WebLLM / Cloud Proxy) | Grounded resume reviewer, JD-gap analyzer, coding/system-design tutor, interview evaluator |
| `core/learner-model` | Rolling mistake-category tracker, adaptive difficulty, micro-drill scheduler from real user attempts | Spaced-repetition skill-gap drills, interview weak-spot targeting, career readiness timeline |
| `core/a11y-primitives` | `ConfirmDialog`, keyboard focus trap, reduced-motion hooks, `aria-live` announcer | Consistent WCAG-aligned UX across every learning/career module |

---

## 5. Evaluation of Zero-Cost Future LLM Options (Not Yet Implemented)

> **Honesty Note:** Milestone 3.1 uses **deterministic, tool-grounded templates and routing** — it is **not** generative AI. The optional `ModelProvider` interface (`src/agents/core/modelProvider.ts`) is prepared so any of the following zero-cost options can be plugged in later without rewriting agents or tools:

| Option | Cost | Privacy | Hardware Requirements | Limitations | Deployment Implications |
|---|---|---|---|---|---|
| **Deterministic Templates** *(Current — M3.1)* | $0 | 100% local | Any device | Fixed phrasing; no free-form conversation | Works everywhere, zero setup, zero hallucination |
| **Ollama Local LLM** (`llama3.2:3b` / `qwen2.5:3b`) | $0 | 100% local | 8 GB RAM min (16 GB comfortable); optional GPU | Users must install Ollama locally; slower on CPU | Local dev/desktop only (`127.0.0.1:11434`); not usable on static web hosts |
| **WebLLM (WebGPU)** (`Qwen2.5-1.5B` / `Llama-3.2-1B`) | $0 | 100% in-browser | WebGPU-capable browser + 4–8 GB VRAM/unified RAM | 0.9–2 GB one-time model download; Safari/mobile limits | Works on static hosts once cached; add explicit opt-in download button |
| **Groq / Gemini Free Cloud Tier** (via `/api/coach` proxy) | $0 (free tier quotas) | Sends prompt text to external API | Any device | Strict RPM/TPD rate limits, network dependency, data policy | Requires server-side proxy with API key isolation, per-IP rate limits & user consent |

---

## 6. Phased Implementation Plan for Milestone 3

1. **3.1 — Reusable Agentic AI Foundation *(Complete)*:** Domain-agnostic `src/agents/core/` (orchestrator, registries, bounded memory, execution limits, cancellation, stale-state guard, `ModelProvider` contract) + `src/agents/chess/` (6 grounded tools, FEN eval cache, unified `IntentRouter`, `ChessFactVerifier`, 4 functional chess agents, contextual follow-ups) integrated cleanly into `Game.tsx`.
2. **3.2 — Multi-PV Tactical Analysis & Micro-Drills:** Add Stockfish `MultiPV 3`, pin/skewer/discovered-attack detectors, and interactive puzzle generation from the player's own saved blunders.
3. **3.3 — Optional Zero-Cost `ModelProvider` Adapter + Fact Verifier:** Plug in Ollama (local dev) and/or opt-in rate-limited `/api/coach` proxy with automatic fallback to deterministic templates if verification fails or offline.
4. **3.4 — Accessibility Agent & E2E Testing:** Add quadrant board sweeps, adaptive speech pacing, Playwright + `@axe-core/playwright` E2E verification, and extract `src/agents/core/` for the future AI Personalized Learning & Career Development Ecosystem.
