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

export async function enhanceWithOptionalModel(params: {
  service: HybridModelService;
  baseResponse: AgentResponse;
  userInput: string;
  state: ChessStateSnapshot;
  verbosity?: "simple" | "normal" | "concise";
  signal?: AbortSignal;
}): Promise<EnhancedResponse> {
  const { service, baseResponse, userInput, state, verbosity = "normal", signal } = params;

  // Never call a remote model for offline mode, failed responses, or game-mutating intents.
  if (
    service.getMode() === "offline" ||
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

  const facts = buildMinimizedFacts(baseResponse.groundedFacts, 10, 900);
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
