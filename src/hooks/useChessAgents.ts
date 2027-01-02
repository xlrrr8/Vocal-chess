import { useCallback, useEffect, useRef, useState } from "react";
import type { EngineProvider } from "../engine/types";
import type { AgentResponse } from "../agents/core/types";
import type { IntelligenceMode, ModelProviderStatus } from "../agents/core/modelProvider";
import { ChessConversationService } from "../agents/chess/conversationService";
import type { ChessStateSnapshot } from "../agents/chess/types";

export interface AgentAskResult extends AgentResponse {
  provenance?: "deterministic" | "model-grounded";
  detailedProvenance?: "rule-based-semantic" | "rule-based-deterministic" | "model-grounded" | "clarification";
  verifiedFactsSummary?: string;
  modelId?: string;
  fallbackReason?: string;
}

export interface UseChessAgentsOptions {
  initialMode?: IntelligenceMode;
  onModeChange?: (mode: IntelligenceMode) => void;
  getAccessToken?: () => string | undefined;
  getMemoryFacts?: () => string[];
}

export function useChessAgents(
  getEngine: () => EngineProvider | null,
  options: UseChessAgentsOptions = {}
) {
  const serviceRef = useRef<ChessConversationService | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const [isBusy, setIsBusy] = useState(false);
  const [intelligenceMode, setModeState] = useState<IntelligenceMode>(options.initialMode ?? "offline");
  const [providerStatus, setProviderStatus] = useState<ModelProviderStatus>(() => ({
    id: "deterministic",
    label: "Deterministic (Offline)",
    locality: "deterministic",
    available: true,
    enabled: true,
    cooldownSeconds: 0,
    remainingToday: Number.POSITIVE_INFINITY,
    lastOutcome: "none",
  }));

  const ensureService = useCallback(() => {
    if (!serviceRef.current) {
      serviceRef.current = new ChessConversationService(getEngine, {
        getAccessToken: () => optionsRef.current.getAccessToken?.(),
        getMemoryFacts: () => optionsRef.current.getMemoryFacts?.() ?? [],
      });
    }
    return serviceRef.current;
  }, [getEngine]);

  // Synchronize persisted AI mode across route navigation & reloads.
  useEffect(() => {
    const targetMode = options.initialMode ?? "offline";
    const svc = ensureService();
    if (svc.getMode() !== targetMode) {
      setModeState(targetMode);
      void svc.setMode(targetMode).then((status) => setProviderStatus(status));
    }
  }, [options.initialMode, ensureService]);

  useEffect(() => {
    return () => {
      serviceRef.current?.cancel();
    };
  }, []);

  const setIntelligenceMode = useCallback(
    async (nextMode: IntelligenceMode) => {
      const svc = ensureService();
      optionsRef.current.onModeChange?.(nextMode);
      setModeState(nextMode);
      const status = await svc.setMode(nextMode);
      setProviderStatus(status);
    },
    [ensureService]
  );

  const cancelAgent = useCallback(() => {
    serviceRef.current?.cancel();
    setIsBusy(false);
  }, []);

  const matchesAgentQuery = useCallback(
    (input: string, state: ChessStateSnapshot): boolean => {
      return ensureService().isReadOnlyQuery(input, state);
    },
    [ensureService]
  );

  const askAgent = useCallback(
    async (
      input: string,
      state: ChessStateSnapshot,
      getCurrentState: () => ChessStateSnapshot
    ): Promise<AgentAskResult> => {
      const svc = ensureService();
      setIsBusy(true);
      try {
        const reply = await svc.ask(input, state, getCurrentState);
        setProviderStatus(svc.getStatus());
        return {
          ...reply,
          provenance: reply.legacyProvenance,
          detailedProvenance: reply.provenance,
          verifiedFactsSummary: reply.verifiedFactsSummary,
          modelId: reply.modelId,
          fallbackReason: reply.fallbackReason,
        };
      } finally {
        setIsBusy(false);
      }
    },
    [ensureService]
  );

  const clearAgentMemory = useCallback(() => {
    serviceRef.current?.clearMemory();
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
