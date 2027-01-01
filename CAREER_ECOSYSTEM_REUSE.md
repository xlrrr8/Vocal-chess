# Career Ecosystem Reuse & Extraction Plan

This plan maps the domain-agnostic modules built inside **Vocal Chess 2.0** so they can be cleanly extracted into a shared package (e.g., `@ecosystem/agent-core`) for the separate **AI Personalized Learning and Career Development Platform** — **without modifying that project today**.

---

## 1. Reusable Component Inventory

| # | Component | Source Path (Vocal Chess 2.0) | Chess Coupling | Career Ecosystem Equivalent |
|---|---|---|---|---|
| 1 | **Agent Orchestrator** | [`src/agents/core/orchestrator.ts`](src/agents/core/orchestrator.ts) | None (`AgentOrchestrator<TState, TIntent>`) | Coordinates Resume, Mock Interview, Study Plan, and Skill-Gap agents with bounded execution, timeouts, cancellation, stale-state checks, and `collaborate()` traces |
| 2 | **Intent Router Contract** | [`src/agents/core/types.ts`](src/agents/core/types.ts) (`IntentRouter`) + pattern in [`src/agents/chess/intentRouter.ts`](src/agents/chess/intentRouter.ts) | Interface is generic; chess rules stay in adapter | Ordered deterministic router (exact app commands → contextual follow-ups → optional LLM intent fallback) |
| 3 | **Tool Registry** | [`src/agents/core/registry.ts`](src/agents/core/registry.ts) (`ToolRegistry`) | None | Registers typed read-only tools (`parse_resume`, `get_job_match`, `fetch_roadmap`, `score_answer`) with duplicate-name guards |
| 4 | **Agent Registry** | [`src/agents/core/registry.ts`](src/agents/core/registry.ts) (`AgentRegistry`) | None | Manages specialized career agents and capability discovery |
| 5 | **Model-Provider Abstraction** | [`src/agents/core/modelProvider.ts`](src/agents/core/modelProvider.ts) + [`src/agents/core/providers.ts`](src/agents/core/providers.ts) | None | Drop-in `DeterministicFallbackProvider`, `RemoteProxyModelProvider`, `OllamaLocalProvider`, and `HybridModelService` for \$0-first career coaching |
| 6 | **Context & Session Memory** | [`src/agents/core/memory.ts`](src/agents/core/memory.ts) (`SessionMemory`) | None | Tracks recent turn topic, entity, full/simple response, and grounded facts for follow-ups (*"Why?"*, *"Explain simpler"*, *"Repeat"*) |
| 7 | **Privacy & Safety Guards** | [`src/agents/core/promptGuard.ts`](src/agents/core/promptGuard.ts) + [`functions/api/_shared.ts`](functions/api/_shared.ts) | None | `sanitizeUserInput`, `buildMinimizedFacts`, `isOutputSafe`, `validateStructuredJson`, `TokenRequestBudget`, and edge CORS/rate-limit helpers |
| 8 | **Learning Profile Pattern** | [`src/learning/learningProfile.ts`](src/learning/learningProfile.ts) | Schema uses chess fields; versioned storage pattern is reusable | Generalize to `LearnerProfile` (`sessionsCompleted`, `recurringGaps`, `masteredTopics`, `preferences`, disable/reset/inspect controls, zero unnecessary PII) |
| 9 | **Personalized Practice Generator** | [`src/learning/practiceGenerator.ts`](src/learning/practiceGenerator.ts) | Puzzles use chess FENs; progressive hint & review loop is reusable | Turns real interview/quiz mistakes into targeted micro-drills with progressive hints (`1/2/3`) and answer verification |
| 10 | **Response Fact Verifier** | [`src/agents/core/types.ts`](src/agents/core/types.ts) (`FactVerifier`) + pattern in [`src/agents/chess/factVerifier.ts`](src/agents/chess/factVerifier.ts) | Interface is generic; chess SAN check stays in chess adapter | Verifies LLM claims against tool outputs (e.g., reject fabricated resume bullets, fake citations, or unverified salary/metrics) |

**Bonus Reusable V3 Platform, UI & Voice Assets:**
- [`src/platform/`](src/platform/) (`auth/`, `sync/`, `memory/`, `admin/`): Supabase Auth client (supports modern `sb_publishable_` keys, blocks `service_role`/`sb_secret_`), PBKDF2 local fallback, RBAC, owner-isolated offline sync queue (`expectedUserId`), idempotent guest-to-account migration, and PII-redacted telemetry.
- [`functions/api/_authAndQuota.ts`](functions/api/_authAndQuota.ts) + [`supabase/migrations/002_atomic_ai_quota.sql`](supabase/migrations/002_atomic_ai_quota.sql) + [`supabase/migrations/003_fix_quota_greatest.sql`](supabase/migrations/003_fix_quota_greatest.sql): Zero-parameter transactional PostgreSQL RPC atomic quota & concurrency lease guard (`public.ai_quota_policy` singleton revoked from all clients, `set search_path = ''`, `email_confirmed_at` check, admin check before `pg_advisory_xact_lock`, plain SQL `greatest()`, owner-only release) reusable verbatim across any free-tier Cloudflare + Supabase app. Note: on Cloudflare Pages, always scope secrets via `deployment_configs.preview.env_vars` API or Dashboard Preview tab rather than `wrangler pages secret put` (which targets Production).
- [`src/components/AppShell.tsx`](src/components/AppShell.tsx): Responsive dark-glass workspace sidebar with PWA `beforeinstallprompt` button and accessible mobile menu.
- [`src/audioVad.ts`](src/audioVad.ts) + [`src/speech.ts`](src/speech.ts) + [`src/VoiceController.tsx`](src/VoiceController.tsx): Hands-free voice mock interviews with echo/TTS protection.
- [`src/components/ConfirmDialog.tsx`](src/components/ConfirmDialog.tsx): Accessible keyboard-trapped modal dialog replacing `window.confirm()`.

---

## 2. Clean Extraction Steps (Zero Regression Risk)

1. **Create Workspace Package (`packages/agent-core/`):**
   - Copy verbatim: `types.ts`, `registry.ts`, `memory.ts`, `orchestrator.ts`, `modelProvider.ts`, `promptGuard.ts`, `providers.ts` from `src/agents/core/`. *(These files already have **zero** React, DOM, or `chess.js` imports!)*
2. **Create Shared Edge Guard Package (`packages/edge-proxy-guards/`):**
   - Extract origin checks, `checkIpRateLimit`, `sanitizeCoachText`, `isCoachOutputSafe`, and KV daily-budget helpers from `functions/api/_shared.ts`.
3. **Define Domain Adapter Interface in Career Platform:**
   - Replace `ChessStateSnapshot` with `CareerSessionSnapshot` (current module, role target, minimized skill counts).
   - Implement `CareerIntentRouter`, `CareerFactVerifier`, and read-only tools (`get_learner_summary`, `analyze_resume_facts`, `generate_interview_question`).
4. **Generalize Learning Profile & Micro-Drills:**
   - Parameterize `LearningProfile<TMistake>` with a versioned schema, explicit `enabled` toggle, `reset()`, and a restricted read-only summary tool that never ships raw documents/PII to remote LLMs.
5. **Preserve Offline-First Policy:**
   - Keep `DeterministicFallbackProvider` as the default mode; require explicit user opt-in for proxied LLMs; cap daily spend/quota at the edge worker.
6. **Port Contract Tests First:**
   - Reuse test patterns from `tests/agents.cjs`, `tests/milestone33.cjs`, and `tests/milestone5-edge.cjs` (stale-state rejection, cancellation, prompt-injection stripping, PII scrubbing, daily-budget `429` exhaustion).
