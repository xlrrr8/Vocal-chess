// Optional hybrid generative narration enhancer.
// Strictly grounds every model-phrased response in verified chess.js/Stockfish
// facts, rejects unsafe or hallucinated SAN tokens, and falls back transparently
// to deterministic explanations on any failure.

import { Chess } from "chess.js";
import { detectAllTactics } from "../../engine/tactics";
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
  "unknown",
  "followup_why",
  "what_if",
  "king_safety",
  "explain_mistakes_simple",
  "practice_recommendation",
  "previous_move",
  "compare_moves",
  "better_move",
]);

export function buildLiveBoardFactsForModel(state: ChessStateSnapshot): string[] {
  const facts: string[] = [];
  try {
    const g = new Chess(state.fen);
    const turn = g.turn() === "w" ? "White" : "Black";
    facts.push(`FEN: ${state.fen}`);
    facts.push(`Side to move: ${turn}; legal moves count: ${g.moves().length}; half-moves played: ${state.history.length}.`);
    if (g.isCheckmate()) facts.push("Status: Checkmate.");
    else if (g.isDraw()) facts.push("Status: Draw.");
    else if (g.isCheck()) facts.push(`Status: ${turn} is currently in check.`);
    const last = state.history[state.history.length - 1];
    if (last) facts.push(`Last move played: ${last.color === "w" ? "White" : "Black"} ${last.san} (${last.from} to ${last.to}).`);
    const tactics = detectAllTactics(state.fen);
    for (const t of tactics.slice(0, 3)) facts.push(t.description);
  } catch {
    facts.push("Board position summary unavailable.");
  }
  return facts;
}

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

  // Never call a remote model for offline mode, simple deterministic intents, or game-mutating intents.
  // Allow "unknown" / open-ended read-only questions through using live verified board facts.
  const isOpenEndedFallback =
    baseResponse.intentKind === "unknown" ||
    Boolean((baseResponse.data as Record<string, unknown> | undefined)?.needsClarification);

  if (
    service.getMode() === "offline" ||
    !isComplexConversationalIntent(baseResponse.intentKind) ||
    (!baseResponse.ok && !isOpenEndedFallback) ||
    baseResponse.mutatesState ||
    baseResponse.stale ||
    baseResponse.cancelled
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

  const baseFacts =
    baseResponse.groundedFacts.length > 0
      ? baseResponse.groundedFacts
      : buildLiveBoardFactsForModel(state);
  const facts = buildMinimizedFacts([...baseFacts, ...memoryFacts.slice(0, 3)], 12, 950);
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
