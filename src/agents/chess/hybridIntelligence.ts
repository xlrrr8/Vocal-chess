// Optional hybrid generative narration enhancer.
// Strictly grounds every model-phrased response in verified chess.js/Stockfish
// facts, rejects unsafe or hallucinated SAN tokens, and falls back transparently
// to deterministic explanations on any failure.

import { Chess } from "chess.js";
import type { AgentResponse } from "../core/types";
import type { HybridModelService } from "./../core/providers";
import { buildMinimizedFacts, isOutputSafe } from "../core/promptGuard";
import { ChessFactVerifier } from "./factVerifier";
import type { ChessStateSnapshot } from "./types";

export interface EnhancedResponse {
  text: string;
  provenance: "deterministic" | "model-grounded";
  modelId?: string;
  fallbackReason?: string;
  cancelled?: boolean;
}

const verifier = new ChessFactVerifier();

/**
 * Smart hybrid routing: simple deterministic commands (moves, controls, greetings,
 * off-topic, rule lookups) stay 100% deterministic (0 tokens, 0 ms). Only complex
 * conversational explanations qualify for optional grounded LLM narration.
 */
export const COMPLEX_CONVERSATIONAL_INTENTS = new Set<string>([
  "coach",
  "semantic_question",
  "followup_why",
  "what_if",
  "king_safety",
  "explain_mistakes_simple",
  "practice_recommendation",
  "previous_move",
  "compare_moves",
  "better_move",
]);

export function isComplexConversationalIntent(intentKind: string): boolean {
  return COMPLEX_CONVERSATIONAL_INTENTS.has(intentKind);
}

export async function enhanceWithOptionalModel(params: {
  service: HybridModelService;
  baseResponse: AgentResponse;
  userInput: string;
  state: ChessStateSnapshot;
  memoryFacts?: string[];
  verbosity?: "simple" | "normal" | "concise";
  signal?: AbortSignal;
}): Promise<EnhancedResponse> {
  const { service, baseResponse, userInput, state, memoryFacts = [], verbosity = "normal", signal } = params;

  // Never call a remote model for offline mode, simple deterministic intents, failed responses, or game-mutating intents.
  if (
    service.getMode() === "offline" ||
    !isComplexConversationalIntent(baseResponse.intentKind) ||
    !baseResponse.ok ||
    baseResponse.mutatesState ||
    baseResponse.stale ||
    baseResponse.cancelled ||
    baseResponse.groundedFacts.length === 0
  ) {
    return {
      text: baseResponse.text,
      provenance: "deterministic",
    };
  }

  let allowedMoves: string[] = [];
  try {
    const g = new Chess(state.fen);
    allowedMoves = g.moves().slice(0, 60);
  } catch {
    allowedMoves = [];
  }
  for (const h of state.history.slice(-10)) {
    if (!allowedMoves.includes(h.san)) allowedMoves.push(h.san);
  }

  const facts = buildMinimizedFacts([...baseResponse.groundedFacts, ...memoryFacts.slice(0, 3)], 12, 950);
  const result = await service.generate({
    task: "explain",
    systemPrompt: "Explain ONLY the provided verified chess facts in 1-3 concise plain sentences.",
    userPrompt: userInput,
    groundedFacts: facts,
    allowedMoves,
    verbosity,
    signal,
  });

  if (result.cancelled) {
    return {
      text: baseResponse.text,
      provenance: "deterministic",
      cancelled: true,
      fallbackReason: "Cancelled",
    };
  }

  if (!result.ok || result.locality === "deterministic" || !result.text) {
    return {
      text: baseResponse.text,
      provenance: "deterministic",
      fallbackReason: result.error || "Fallback to deterministic explanation",
    };
  }

  if (!isOutputSafe(result.text)) {
    return {
      text: baseResponse.text,
      provenance: "deterministic",
      fallbackReason: "Unsafe model output rejected",
    };
  }

  // Verify all SAN move tokens claimed by the model against real legal/history/fact sets.
  const check = verifier.verify(
    {
      ...baseResponse,
      text: result.text,
      groundedFacts: facts,
    },
    state
  );

  if (!check.valid) {
    return {
      text: baseResponse.text,
      provenance: "deterministic",
      fallbackReason: `Fact check rejected ungrounded claim: ${check.issues[0]}`,
    };
  }

  return {
    text: result.text,
    provenance: "model-grounded",
    modelId: result.modelId,
  };
}
