// Unified, UI-independent Conversational Orchestration Service.
// Single shared layer powering:
//   - Standalone AI Assistant page
//   - In-game Beginner / Accessibility Coach
//   - Voice natural-language query pathway
//   - Future Agentic AI Learning & Career Development Ecosystem
//
// Guarantees:
//   1. Persistent multi-turn SessionMemory across turns
//   2. Strictly read-only execution for coaching/conceptual questions (never mutates game)
//   3. Live position fingerprinting (rejects stale suggestions if board changes)
//   4. Honest provenance labeling ("rule-based-semantic" | "rule-based-deterministic" | "model-grounded")
//   5. Optional zero-cost LLM enhancement (Groq proxy / Ollama) with automatic offline fallback

import type { EngineProvider } from "../../engine/types";
import type { AgentResponse } from "../core/types";
import type { IntelligenceMode, ModelProviderStatus } from "../core/modelProvider";
import { HybridModelService } from "../core/providers";
import { createChessOrchestrator } from "./createChessOrchestrator";
import type { ChessAgentSystem } from "./createChessOrchestrator";
import { enhanceWithOptionalModel } from "./hybridIntelligence";
import type { ChessIntent, ChessStateSnapshot } from "./types";

export type ProvenanceLabel =
  | "rule-based-semantic"
  | "rule-based-deterministic"
  | "model-grounded"
  | "clarification";

export interface ConversationReply extends AgentResponse {
  provenance: ProvenanceLabel;
  legacyProvenance: "deterministic" | "model-grounded";
  fallbackReason?: string;
  verifiedFactsSummary?: string;
  usedTools: string[];
  modelId?: string;
}

export interface ConversationServiceOptions {
  getAccessToken?: () => string | undefined;
  getMemoryFacts?: () => string[];
}

export const READ_ONLY_QUERY_INTENTS = new Set<ChessIntent["kind"]>([
  "analysis_eval",
  "analysis_threats",
  "better_move",
  "compare_moves",
  "king_safety",
  "what_if",
  "soft_hint",
  "explain_mistakes_simple",
  "practice_recommendation",
  "piece_status",
  "previous_move",
  "illegal_move_reason",
  "semantic_question",
  "followup_why",
  "followup_repeat",
  "followup_simpler",
  "position_summary",
  "greeting",
  "off_topic",
  "unknown",
]);

/**
 * Reusable conversational service wrapping orchestrator + memory + hybrid model adapter.
 * Zero React imports so the same class can be tested in Node or embedded in other apps.
 */
export class ChessConversationService {
  private readonly system: ChessAgentSystem;
  private readonly modelService: HybridModelService;
  private options: ConversationServiceOptions;

  constructor(
    getEngine: () => EngineProvider | null,
    options: ConversationServiceOptions = {},
    modelService?: HybridModelService
  ) {
    this.system = createChessOrchestrator(getEngine);
    this.modelService = modelService ?? new HybridModelService();
    this.options = options;
    this.modelService.setTokenGetter(() => this.options.getAccessToken?.());
  }

  updateOptions(options: ConversationServiceOptions): void {
    this.options = options;
  }

  getSystem(): ChessAgentSystem {
    return this.system;
  }

  getModelService(): HybridModelService {
    return this.modelService;
  }

  getMode(): IntelligenceMode {
    return this.modelService.getMode();
  }

  async setMode(mode: IntelligenceMode): Promise<ModelProviderStatus> {
    this.modelService.setMode(mode);
    if (mode === "hybrid") {
      await this.modelService.checkRemoteAvailability();
    }
    return this.modelService.getStatus();
  }

  getStatus(): ModelProviderStatus {
    return this.modelService.getStatus();
  }

  cancel(): void {
    this.system.orchestrator.cancelActive();
    this.modelService.cancel();
  }

  clearMemory(): void {
    this.cancel();
    this.system.memory.clear();
    this.system.evalCache.clear();
  }

  isReadOnlyQuery(input: string, state: ChessStateSnapshot): boolean {
    const intent = this.system.router.route(input, state, this.system.memory.snapshot());
    return READ_ONLY_QUERY_INTENTS.has(intent.kind);
  }

  route(input: string, state: ChessStateSnapshot): ChessIntent {
    return this.system.router.route(input, state, this.system.memory.snapshot());
  }

  async ask(
    input: string,
    state: ChessStateSnapshot,
    getCurrentState: () => ChessStateSnapshot = () => state
  ): Promise<ConversationReply> {
    const base = await this.system.orchestrator.handle({
      input,
      state,
      getCurrentState,
    });

    const usedTools = base.trace?.toolsCalled ?? [];
    const dataObj = (base.data ?? {}) as Record<string, unknown>;
    const needsClarification = Boolean(dataObj.needsClarification);

    const baseProvenance: ProvenanceLabel = needsClarification
      ? "clarification"
      : base.intentKind === "semantic_question"
      ? "rule-based-semantic"
      : "rule-based-deterministic";

    const canUseAuthorizedModel =
      this.modelService.getMode() === "hybrid" &&
      !base.mutatesState &&
      !base.stale &&
      !base.cancelled &&
      base.intentKind !== "greeting" &&
      base.intentKind !== "off_topic" &&
      (base.ok || base.intentKind === "unknown" || needsClarification);

    if (canUseAuthorizedModel) {
      const enhanced = await enhanceWithOptionalModel({
        service: this.modelService,
        baseResponse: base,
        userInput: input,
        state,
        memoryFacts: this.options.getMemoryFacts?.() ?? [],
        verbosity: state.mode === "beginner" ? "simple" : "normal",
      });
      const latest = getCurrentState();
      if (latest.fen !== state.fen) {
        return {
          ...base,
          ok: false,
          stale: true,
          text: "The board changed while I was preparing the explanation. Please ask again.",
          provenance: "rule-based-deterministic",
          legacyProvenance: "deterministic",
          usedTools,
        };
      }
      return {
        ...base,
        text: enhanced.text,
        provenance: enhanced.provenance === "model-grounded" ? "model-grounded" : baseProvenance,
        legacyProvenance: enhanced.provenance,
        fallbackReason: enhanced.fallbackReason,
        verifiedFactsSummary: enhanced.verifiedFactsSummary,
        modelId: enhanced.modelId,
        cancelled: Boolean(enhanced.cancelled),
        usedTools,
      };
    }

    return {
      ...base,
      provenance: baseProvenance,
      legacyProvenance: "deterministic",
      usedTools,
    };
  }
}
