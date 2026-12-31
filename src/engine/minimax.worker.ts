// Dedicated Web Worker running local alpha-beta Minimax off the main UI thread.
// Keeps React rendering, animations, audio, and voice recognition responsive.

import { findBestMoveDetailed } from "../ChessEngine";

interface WorkerRequest {
  id: number;
  type: "init" | "evaluate" | "cancel";
  fen?: string;
  depth?: number;
  budgetMs?: number;
}

const cancelledIds = new Set<number>();

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg || typeof msg.type !== "string") return;

  if (msg.type === "init") {
    self.postMessage({ id: msg.id, type: "ready", backend: "minimax-worker" });
    return;
  }

  if (msg.type === "cancel") {
    if (typeof msg.id === "number") cancelledIds.add(msg.id);
    return;
  }

  if (msg.type === "evaluate") {
    if (cancelledIds.has(msg.id)) {
      cancelledIds.delete(msg.id);
      self.postMessage({ id: msg.id, type: "cancelled" });
      return;
    }

    const started = performance.now();
    try {
      const fen = String(msg.fen || "");
      const depth = Math.max(1, Math.min(4, Number(msg.depth || 2)));
      const budgetMs =
        typeof msg.budgetMs === "number" && Number.isFinite(msg.budgetMs)
          ? Math.max(50, msg.budgetMs)
          : 1500;

      const result = findBestMoveDetailed(fen, depth, budgetMs);
      if (cancelledIds.has(msg.id)) {
        cancelledIds.delete(msg.id);
        self.postMessage({ id: msg.id, type: "cancelled" });
        return;
      }

      const elapsedMs = Math.round(performance.now() - started);
      self.postMessage({
        id: msg.id,
        type: "result",
        result: {
          bestMove: result.bestMove,
          score:
            result.mateIn !== null
              ? { type: "mate", value: result.mateIn }
              : { type: "cp", value: Math.round(result.scoreCp) },
          depth: result.depth,
          pv: result.pv,
          backend: "minimax-worker",
          elapsedMs,
        },
      });
    } catch (error) {
      self.postMessage({
        id: msg.id,
        type: "error",
        error: error instanceof Error ? error.message : "Engine evaluation failed",
      });
    }
  }
};
