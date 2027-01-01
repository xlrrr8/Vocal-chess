import { useCallback, useEffect, useRef, useState } from "react";
import type { Move } from "chess.js";
import { EngineManager } from "../engine/engineManager";
import { analyzeGame } from "../engine/analysis";
import { ENGINE_DIFFICULTIES } from "../engine/types";
import type {
  AnalysisProgress,
  EngineBackendKind,
  EngineDifficulty,
  EngineEvalResult,
  GameAnalysisResult,
} from "../engine/types";

export function useChessEngine() {
  const managerRef = useRef<EngineManager | null>(null);
  const moveAbortRef = useRef<AbortController | null>(null);
  const analysisAbortRef = useRef<AbortController | null>(null);
  const liveEvalAbortRef = useRef<AbortController | null>(null);

  const [backend, setBackend] = useState<EngineBackendKind>("stockfish-wasm");
  const [isThinking, setIsThinking] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<AnalysisProgress | null>(null);
  const [analysis, setAnalysis] = useState<GameAnalysisResult | null>(null);
  const [liveEval, setLiveEval] = useState<EngineEvalResult | null>(null);
  const [isLiveEvalBusy, setIsLiveEvalBusy] = useState(false);
  const [engineError, setEngineError] = useState<string>("");

  const ensureManager = useCallback(() => {
    if (!managerRef.current) {
      managerRef.current = new EngineManager();
    }
    return managerRef.current;
  }, []);

  useEffect(() => {
    let active = true;
    const manager = ensureManager();
    void manager
      .init()
      .then(() => {
        if (active) setBackend(manager.kind);
      })
      .catch(() => {
        if (active) setBackend("minimax-sync");
      });

    return () => {
      active = false;
      moveAbortRef.current?.abort();
      analysisAbortRef.current?.abort();
      liveEvalAbortRef.current?.abort();
      managerRef.current?.dispose();
      managerRef.current = null;
    };
  }, [ensureManager]);

  const cancelMove = useCallback(() => {
    moveAbortRef.current?.abort();
    moveAbortRef.current = null;
    setIsThinking(false);
  }, []);

  const cancelAnalysis = useCallback(() => {
    analysisAbortRef.current?.abort();
    analysisAbortRef.current = null;
    setIsAnalyzing(false);
  }, []);

  const clearAnalysis = useCallback(() => {
    cancelAnalysis();
    setAnalysis(null);
    setAnalysisProgress(null);
  }, [cancelAnalysis]);

  const requestBestMove = useCallback(
    async (
      fen: string,
      difficulty: EngineDifficulty
    ): Promise<EngineEvalResult | null> => {
      moveAbortRef.current?.abort();
      const controller = new AbortController();
      moveAbortRef.current = controller;

      const settings = ENGINE_DIFFICULTIES[difficulty];
      const manager = ensureManager();
      setIsThinking(true);
      setEngineError("");

      try {
        const targetDepth =
          manager.kind === "stockfish-wasm"
            ? settings.depth
            : settings.minimaxDepth;
        const result = await manager.evaluate({
          fen,
          depth: targetDepth,
          budgetMs: settings.budgetMs,
          timeoutMs: Math.max(5000, settings.budgetMs + 4000),
          skillLevel: settings.stockfishSkill,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return null;
        setBackend(result.backend);
        return result;
      } catch (error) {
        if ((error as Error)?.name === "AbortError") {
          return null;
        }
        setEngineError("Engine encountered an error and recovered with fallback.");
        return null;
      } finally {
        if (moveAbortRef.current === controller) {
          moveAbortRef.current = null;
          setIsThinking(false);
        }
      }
    },
    [ensureManager]
  );

  const runGameAnalysis = useCallback(
    async (
      history: Move[],
      depth = 2
    ): Promise<GameAnalysisResult | null> => {
      analysisAbortRef.current?.abort();
      const controller = new AbortController();
      analysisAbortRef.current = controller;

      const manager = ensureManager();
      setIsAnalyzing(true);
      setAnalysisProgress({ completed: 0, total: history.length });
      setEngineError("");

      try {
        const effectiveDepth =
          manager.kind === "stockfish-wasm" ? Math.max(depth, 8) : depth;
        const result = await analyzeGame(history, manager, {
          depth: effectiveDepth,
          budgetMsPerMove: manager.kind === "stockfish-wasm" ? 550 : 450,
          signal: controller.signal,
          onProgress: (progress) => {
            if (!controller.signal.aborted) {
              setAnalysisProgress(progress);
            }
          },
        });
        setBackend(result.engineBackend);
        if (!result.cancelled) {
          setAnalysis(result);
        }
        return result;
      } catch (error) {
        if ((error as Error)?.name === "AbortError") {
          return null;
        }
        setEngineError("Unable to complete game analysis.");
        return null;
      } finally {
        if (analysisAbortRef.current === controller) {
          analysisAbortRef.current = null;
          setIsAnalyzing(false);
        }
      }
    },
    [ensureManager]
  );

  const requestLiveEval = useCallback(
    async (fen: string): Promise<EngineEvalResult | null> => {
      liveEvalAbortRef.current?.abort();
      const controller = new AbortController();
      liveEvalAbortRef.current = controller;
      const manager = ensureManager();
      setIsLiveEvalBusy(true);
      try {
        const result = await manager.evaluate({
          fen,
          depth: manager.kind === "stockfish-wasm" ? 9 : 2,
          budgetMs: manager.kind === "stockfish-wasm" ? 450 : 350,
          timeoutMs: 4500,
          skillLevel: 20,
          multiPv: manager.kind === "stockfish-wasm" ? 2 : 1,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return null;
        setBackend(result.backend);
        setLiveEval(result);
        return result;
      } catch {
        return null;
      } finally {
        if (liveEvalAbortRef.current === controller) {
          liveEvalAbortRef.current = null;
          setIsLiveEvalBusy(false);
        }
      }
    },
    [ensureManager]
  );

  const cancelLiveEval = useCallback(() => {
    liveEvalAbortRef.current?.abort();
    liveEvalAbortRef.current = null;
    setIsLiveEvalBusy(false);
  }, []);

  return {
    backend,
    isThinking,
    isAnalyzing,
    analysisProgress,
    analysis,
    liveEval,
    isLiveEvalBusy,
    engineError,
    getEngine: ensureManager,
    requestBestMove,
    requestLiveEval,
    cancelLiveEval,
    runGameAnalysis,
    cancelMove,
    cancelAnalysis,
    clearAnalysis,
  };
}
