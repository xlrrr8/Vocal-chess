import { useCallback, useEffect, useRef, useState } from "react";
import type { EngineProvider } from "../engine/types";
import type { AgentResponse } from "../agents/core/types";
import type { IntelligenceMode, ModelProviderStatus } from "../agents/core/modelProvider";
import { HybridModelService } from "../agents/core/providers";
import { createChessOrchestrator } from "../agents/chess/createChessOrchestrator";
import type { ChessAgentSystem } from "../agents/chess/createChessOrchestrator";
import { enhanceWithOptionalModel } from "../agents/chess/hybridIntelligence";
import type { ChessIntent, ChessStateSnapshot } from "../agents/chess/types";

const AGENT_QUERY_INTENTS = new Set<ChessIntent["kind"]>([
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
  "followup_why",
  "followup_repeat",
  "followup_simpler",
  "position_summary",
  "greeting",
  "off_topic",
]);

export interface AgentAskResult extends AgentResponse {
  provenance?: "deterministic" | "model-grounded";
  fallbackReason?: string;
}

export interface UseChessAgentsOptions {
  getAccessToken?: () => string | undefined;
  getMemoryFacts?: () => string[];
}

export function useChessAgents(
  getEngine: () => EngineProvider | null,
  options: UseChessAgentsOptions = {}
) {
  const systemRef = useRef<ChessAgentSystem | null>(null);
  const modelServiceRef = useRef<HybridModelService | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [isBusy, setIsBusy] = useState(false);
  const [intelligenceMode, setModeState] = useState<IntelligenceMode>("offline");
  const [providerStatus, setProviderStatus] = useState<ModelProviderStatus>(() => ({
    id: "deterministic",
    label: "Deterministic (Offline)",
    locality: "deterministic",
    available: true,
    enabled: true,
    cooldownSeconds: 0,
    remainingToday: Number.POSITIVE_INFINITY,
  }));

  const ensureSystem = useCallback(() => {
    if (!systemRef.current) {
      systemRef.current = createChessOrchestrator(getEngine);
    }
    return systemRef.current;
  }, [getEngine]);

  const ensureModelService = useCallback(() => {
    if (!modelServiceRef.current) {
      const svc = new HybridModelService();
      svc.setTokenGetter(() => optionsRef.current.getAccessToken?.());
      modelServiceRef.current = svc;
    }
    return modelServiceRef.current;
  }, []);

  useEffect(() => {
    return () => {
      systemRef.current?.orchestrator.cancelActive();
      modelServiceRef.current?.cancel();
    };
  }, []);

  const setIntelligenceMode = useCallback(
    async (nextMode: IntelligenceMode) => {
      const svc = ensureModelService();
      svc.setMode(nextMode);
      setModeState(nextMode);
      if (nextMode === "hybrid") {
        await svc.checkRemoteAvailability();
      }
      setProviderStatus(svc.getStatus());
    },
    [ensureModelService]
  );

  const cancelAgent = useCallback(() => {
    systemRef.current?.orchestrator.cancelActive();
    modelServiceRef.current?.cancel();
    setIsBusy(false);
  }, []);

  const matchesAgentQuery = useCallback(
    (input: string, state: ChessStateSnapshot): boolean => {
      const sys = ensureSystem();
      const intent = sys.router.route(input, state, sys.memory.snapshot());
      return AGENT_QUERY_INTENTS.has(intent.kind);
    },
    [ensureSystem]
  );

  const askAgent = useCallback(
    async (
      input: string,
      state: ChessStateSnapshot,
      getCurrentState: () => ChessStateSnapshot
    ): Promise<AgentAskResult> => {
      const sys = ensureSystem();
      const svc = ensureModelService();
      setIsBusy(true);
      try {
        const base = await sys.orchestrator.handle({
          input,
          state,
          getCurrentState,
        });

        if (svc.getMode() === "hybrid" && base.ok && !base.stale && !base.cancelled) {
          const enhanced = await enhanceWithOptionalModel({
            service: svc,
            baseResponse: base,
            userInput: input,
            state,
            memoryFacts: optionsRef.current.getMemoryFacts?.() ?? [],
            verbosity: state.mode === "beginner" ? "simple" : "normal",
          });
          setProviderStatus(svc.getStatus());
          // Re-check staleness after async optional model narration.
          const latest = getCurrentState();
          if (latest.fen !== state.fen) {
            return {
              ...base,
              ok: false,
              stale: true,
              text: "The board changed while I was preparing the explanation. Please ask again.",
              provenance: "deterministic",
            };
          }
          return {
            ...base,
            text: enhanced.text,
            provenance: enhanced.provenance,
            fallbackReason: enhanced.fallbackReason,
            cancelled: Boolean(enhanced.cancelled),
          };
        }

        return {
          ...base,
          provenance: "deterministic",
        };
      } finally {
        setIsBusy(false);
      }
    },
    [ensureSystem, ensureModelService]
  );

  const clearAgentMemory = useCallback(() => {
    systemRef.current?.orchestrator.cancelActive();
    modelServiceRef.current?.cancel();
    systemRef.current?.memory.clear();
    systemRef.current?.evalCache.clear();
  }, []);

  return {
    isAgentBusy: isBusy,
    intelligenceMode,
    providerStatus,
    setIntelligenceMode,
    cancelAgent,
    matchesAgentQuery,
    askAgent,
    clearAgentMemory,
  };
}
