# Milestone 3.3 Technical Design: Optional Zero-Cost Generative LLM Integration

> **Status:** Design Blueprint Only — **No external LLM is installed or active yet.**  
> **Constraint:** $0 paid APIs, strict opt-in, deterministic tool grounding, automatic fallback to Milestone 3.1/3.2 templates.

---

## 1. Design Goal

Add an **optional conversational narration layer** implementing the existing `ModelProvider` interface (`src/agents/core/modelProvider.ts`) so Vocal Chess can phrase verified chess facts more naturally — **without ever sacrificing legality, accuracy, privacy, or zero-cost operation**.

---

## 2. Adapter Architecture

```text
AgentOrchestrator
   │
   ├── 1. Deterministic Tool Layer (chess.js + Stockfish 19 MultiPV + tactics.ts)
   │        └── groundedFacts[]  +  allowedSans[]  +  evalNumbers[]
   │
   ├── 2. Optional ModelProvider (selected via Settings toggle, OFF by default)
   │        ├── NullProvider       (default — uses deterministic templates)
   │        ├── OllamaProvider     (local dev: http://127.0.0.1:11434, llama3.2:3b / qwen2.5:3b)
   │        ├── WebLlmProvider     (optional browser WebGPU, explicit download consent)
   │        └── FreeProxyProvider  (server-side /api/coach -> Groq/Gemini free tier, rate-limited)
   │
   └── 3. Post-Generation Verifier (ChessFactVerifier + Numeric/Eval Guard)
            ├── PASS -> deliver model-narrated explanation (labeled as AI-phrased)
            └── FAIL / Timeout / Offline -> silently fall back to deterministic template
```

---

## 3. Hard Safety & Grounding Rules

1. **Zero invented moves:** `ChessFactVerifier` rejects any response mentioning a SAN/UCI move not present in `groundedFacts`, `legalMoves`, or `history`.
2. **Zero invented evaluations:** Any centipawn/mate claim must match the verified Stockfish score within `±5 cp`.
3. **Never bypasses action safety:** The LLM **cannot** execute moves, reset games, overwrite PGNs, or trigger destructive controls.
4. **Timeout budget:** Max `2500 ms` narration timeout; falls back immediately to deterministic templates if slower.
5. **Privacy & Consent:** Cloud adapters require explicit user opt-in and never upload audio, PII, or full game history beyond the active FEN + concise `groundedFacts`.

---

## 4. Provider Comparison

| Provider | Best For | Setup | Hardware | Privacy |
|---|---|---|---|---|
| `OllamaProvider` | Local dev & desktop demos | Install Ollama + pull `qwen2.5:3b` | 8–16 GB RAM | 100% local |
| `WebLlmProvider` | Offline browser demo on capable laptops | Explicit 1 GB cache download | WebGPU GPU + 4–8 GB VRAM | 100% in-browser |
| `FreeProxyProvider` | Any device (incl. mobile) with internet | Set `GROQ_API_KEY` or `GEMINI_API_KEY` on backend | Any device | Prompts leave device (consent required) |

---

## 5. Career Development Ecosystem Reuse

The exact same `ModelProvider` + `FactVerifier` + `SessionMemory` + `LearningProfile` pipeline transfers directly to:
- **Resume Reviewer:** Deterministic ATS/keyword/metric checker -> optional LLM phrasing verified against actual resume text.
- **Mock Interview Coach:** Persistent voice session (`audioVad.ts` + `speech.ts`) + rubric scoring -> personalized follow-up drills from real weak answers.
- **Adaptive Study Planner:** `LearningProfile` weakness tags -> spaced-repetition micro-exercises grounded in verified curriculum facts.
