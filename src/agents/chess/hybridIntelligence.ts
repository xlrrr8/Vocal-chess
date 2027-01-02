// Optional hybrid generative narration enhancer.
// Strictly grounds every model-phrased response in verified chess.js/Stockfish
// facts, rejects unsafe or hallucinated SAN tokens, and falls back transparently
// to deterministic explanations on any failure.

import { Chess } from "chess.js";
import type { AgentResponse } from "../core/types";
import type { HybridModelService } from "./../core/providers";
import { buildMinimizedFacts, isOutputSafe } from "../core/promptGuard";
import { buildStructuredFactsForPrompt, computeExactBoardFacts, isHypotheticalQuery } from "./boardFacts";
import { ChessFactVerifier } from "./factVerifier";
import type { ChessStateSnapshot } from "./types";

export interface EnhancedResponse {
  text: string;
  provenance: "deterministic" | "model-grounded";
  modelId?: string;
  verifiedFactsSummary?: string;
  fallbackReason?: string;
  cancelled?: boolean;
}

export function formatVerifiedFactsSummary(state: ChessStateSnapshot): string {
  try {
    const exact = computeExactBoardFacts(state);
    const turn = exact.turn === "w" ? "White" : "Black";
    const open = exact.openFiles.length ? exact.openFiles.join(", ") : "none";
    const hang = exact.hangingSquares.length
      ? exact.hangingSquares.map((h) => h.square).join(", ")
      : "none";
    const castle = exact.legalCastling.length ? exact.legalCastling.join("/") : "none";
    return `${turn} to move · In check: ${exact.inCheck ? "yes" : "no"} · Open files: ${open} · Hanging: ${hang} · Legal castling: ${castle}`;
  } catch {
    return "";
  }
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

export function buildLiveBoardFactsForModel(state: ChessStateSnapshot, userQuery = ""): string[] {
  return buildStructuredFactsForPrompt(state, userQuery);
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

  const geometryFacts = buildStructuredFactsForPrompt(state, userInput);
  const mergedFacts = [...geometryFacts, ...baseResponse.groundedFacts, ...memoryFacts.slice(0, 3)];
  // Deduplicate while preserving deterministic geometry priority.
  const uniqueFacts = Array.from(new Set(mergedFacts));
  const facts = buildMinimizedFacts(uniqueFacts, 12, 1150);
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

  // Verify SAN move tokens AND board geometry claims (occupants, defenders, attackers, open files).
  const allowHypothetical = isHypotheticalQuery(userInput);
  const check = verifier.verify(
    {
      ...baseResponse,
      text: result.text,
      groundedFacts: facts,
    },
    state,
    { allowHypothetical }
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
    verifiedFactsSummary: formatVerifiedFactsSummary(state),
  };
}
