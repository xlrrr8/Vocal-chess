// Pure helper converting verified Stockfish scores (White perspective) to an
// intuitive vertical evaluation-bar percentage (0% = Black winning, 100% = White winning).

import type { EngineScore } from "./types";

/**
 * Logistic win-chance curve (similar to Lichess/Stockfish evaluation scaling):
 *   cp =    0 -> 50%
 *   cp = +100 -> ~59%
 *   cp = +300 -> ~75%
 *   cp = +600 -> ~89%
 *   mate > 0  -> 100%
 *   mate < 0  -> 0%
 */
export function scoreToWhiteEvalPercent(score: EngineScore | null | undefined): number {
  if (!score) return 50;
  if (score.type === "mate") {
    if (score.value === 0) return 50;
    return score.value > 0 ? 100 : 0;
  }
  const cp = Math.max(-2000, Math.min(2000, score.value));
  const winProb = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
  return Math.max(4, Math.min(96, Math.round(winProb * 10) / 10));
}
