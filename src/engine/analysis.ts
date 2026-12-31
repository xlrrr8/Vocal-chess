// Genuine, cancellable centipawn-loss (CPL) game analyzer.
// Evaluates each position from the mover's perspective, handles mate scores,
// recommends better moves with grounded explanations, and reports honest ACPL
// metrics without inventing fake accuracy percentages.

import { Chess } from "chess.js";
import type { Move } from "chess.js";
import {
  classifyCentipawnLoss,
  computeCentipawnLoss,
  formatEngineScore,
} from "./uciParser";
import type {
  AnalysisProgress,
  ClassificationCounts,
  EngineBackendKind,
  EngineProvider,
  EngineScore,
  GameAnalysisResult,
  MoveAnalysis,
  MoveClassification,
} from "./types";

function emptyCounts(): ClassificationCounts {
  return {
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    blunder: 0,
  };
}

function uciToSan(fen: string, uci: string | null): string | null {
  if (!uci || uci.length < 4) return null;
  try {
    const temp = new Chess(fen);
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci.length >= 5 ? uci[4] : undefined;
    const move = temp.move({ from, to, ...(promotion ? { promotion } : {}) });
    return move ? move.san : null;
  } catch {
    return null;
  }
}

function buildExplanation(
  move: Move,
  classification: MoveClassification,
  cpl: number,
  bestMoveSan: string | null,
  evalBefore: EngineScore,
  evalAfter: EngineScore
): string {
  const sameAsBest = bestMoveSan !== null && bestMoveSan === move.san;
  if (evalAfter.type === "mate" && evalAfter.value === 0) {
    return `${move.san} delivers checkmate.`;
  }

  if (classification === "best" || sameAsBest) {
    return `${move.san} matches the engine's top choice at this depth (eval ${formatEngineScore(evalAfter)}).`;
  }

  const mateBefore =
    evalBefore.type === "mate" &&
    ((move.color === "w" && evalBefore.value > 0) ||
      (move.color === "b" && evalBefore.value < 0));
  const mateAfterAgainstMover =
    evalAfter.type === "mate" &&
    ((move.color === "w" && evalAfter.value < 0) ||
      (move.color === "b" && evalAfter.value > 0));

  const rec = bestMoveSan ? ` Better: ${bestMoveSan}.` : "";

  if (mateAfterAgainstMover) {
    return `${move.san} allows a forced mate (${formatEngineScore(evalAfter)}).${rec}`;
  }

  if (mateBefore && evalAfter.type !== "mate") {
    return `${move.san} misses a forced mate (was ${formatEngineScore(evalBefore)}, now ${formatEngineScore(evalAfter)}).${rec}`;
  }

  if (classification === "excellent" || classification === "good") {
    return `${move.san} is solid (${cpl} cp loss, eval ${formatEngineScore(evalAfter)}).${rec}`;
  }

  const label =
    classification === "blunder"
      ? "Blunder"
      : classification === "mistake"
      ? "Mistake"
      : "Inaccuracy";

  return `${label}: ${move.san} loses ${cpl} cp (${formatEngineScore(evalBefore)} -> ${formatEngineScore(evalAfter)}).${rec}`;
}

export interface AnalyzeGameOptions {
  initialFen?: string;
  depth?: number;
  budgetMsPerMove?: number;
  signal?: AbortSignal;
  onProgress?: (progress: AnalysisProgress) => void;
}

/**
 * Analyze a completed or in-progress game history using an EngineProvider.
 * Reuses post-move evaluation as the next ply's pre-move evaluation so an N-ply
 * game requires only N+1 engine evaluations instead of 2N.
 */
export async function analyzeGame(
  history: Move[],
  provider: EngineProvider,
  options: AnalyzeGameOptions = {}
): Promise<GameAnalysisResult> {
  // Allow deeper search for Stockfish WASM; ChessEngine safely caps Minimax internally.
  const depth = Math.max(1, Math.min(16, options.depth ?? 2));
  const budgetMs = options.budgetMsPerMove ?? 450;
  const totalPlies = history.length;

  const whiteCounts = emptyCounts();
  const blackCounts = emptyCounts();
  const moves: MoveAnalysis[] = [];
  const evalHistory: EngineScore[] = [];

  let whiteCplSum = 0;
  let blackCplSum = 0;
  let whiteCount = 0;
  let blackCount = 0;
  let backend: EngineBackendKind = provider.kind;
  let cancelled = false;

  const replay = options.initialFen ? new Chess(options.initialFen) : new Chess();

  const evaluatePosition = async (fen: string) => {
    const temp = new Chess(fen);
    if (temp.isCheckmate()) {
      const winnerIsBlack = temp.turn() === "w";
      return {
        bestMove: null,
        score: { type: "mate" as const, value: winnerIsBlack ? -0 : 0 },
        depth: 0,
        pv: [],
        backend,
        elapsedMs: 0,
        checkmateLossForTurn: true,
      };
    }
    if (temp.isDraw()) {
      return {
        bestMove: null,
        score: { type: "cp" as const, value: 0 },
        depth: 0,
        pv: [],
        backend,
        elapsedMs: 0,
        checkmateLossForTurn: false,
      };
    }
    const res = await provider.evaluate({
      fen,
      depth,
      budgetMs,
      skillLevel: 20, // Always analyze at full strength regardless of game difficulty
      timeoutMs: Math.max(6000, budgetMs * 4),
      signal: options.signal,
    });
    backend = res.backend;
    return { ...res, checkmateLossForTurn: false };
  };

  let prevEval: Awaited<ReturnType<typeof evaluatePosition>> | null = null;

  try {
    if (totalPlies > 0) {
      if (options.signal?.aborted) {
        cancelled = true;
      } else {
        prevEval = await evaluatePosition(replay.fen());
        evalHistory.push(prevEval.score);
      }
    }

    for (let i = 0; i < totalPlies && !cancelled; i++) {
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }

      const move = history[i];
      const beforeFen = replay.fen();
      const beforeEval = prevEval!;
      const bestMoveUci = beforeEval.bestMove;
      const bestMoveSan = uciToSan(beforeFen, bestMoveUci);

      replay.move({
        from: move.from,
        to: move.to,
        ...(move.promotion ? { promotion: move.promotion } : {}),
      });

      const afterEval = await evaluatePosition(replay.fen());
      evalHistory.push(afterEval.score);

      // Handle terminal checkmate accurately (White checkmated = -mate, Black checkmated = +mate)
      const normalizedAfterScore: EngineScore = afterEval.checkmateLossForTurn
        ? { type: "mate", value: replay.turn() === "w" ? -1 : 1 }
        : afterEval.score;

      const playedUci = move.from + move.to + (move.promotion || "");
      const sameAsBest =
        bestMoveUci !== null &&
        (playedUci === bestMoveUci || (bestMoveSan !== null && bestMoveSan === move.san));

      const rawCpl = afterEval.checkmateLossForTurn
        ? 0
        : sameAsBest
        ? 0
        : computeCentipawnLoss(beforeEval.score, normalizedAfterScore, move.color);

      const classification: MoveClassification = afterEval.checkmateLossForTurn
        ? "best"
        : sameAsBest
        ? "best"
        : classifyCentipawnLoss(rawCpl);

      const displayAfterScore: EngineScore = afterEval.checkmateLossForTurn
        ? { type: "mate", value: 0 }
        : afterEval.score;

      const explanation = buildExplanation(
        move,
        classification,
        rawCpl,
        bestMoveSan,
        beforeEval.score,
        displayAfterScore
      );

      moves.push({
        ply: i + 1,
        moveNumber: Math.floor(i / 2) + 1,
        color: move.color,
        san: move.san,
        uci: playedUci,
        from: move.from,
        to: move.to,
        evalBefore: beforeEval.score,
        evalAfter: displayAfterScore,
        bestMoveUci,
        bestMoveSan,
        centipawnLoss: rawCpl,
        classification,
        explanation,
      });

      if (move.color === "w") {
        whiteCounts[classification]++;
        whiteCplSum += rawCpl;
        whiteCount++;
      } else {
        blackCounts[classification]++;
        blackCplSum += rawCpl;
        blackCount++;
      }

      prevEval = afterEval;

      options.onProgress?.({
        completed: i + 1,
        total: totalPlies,
        currentMoveSan: move.san,
      });
    }
  } catch (error) {
    if ((error as Error)?.name === "AbortError" || options.signal?.aborted) {
      cancelled = true;
    } else {
      throw error;
    }
  }

  const disclaimer =
    backend === "stockfish-wasm"
      ? `Evaluated with Stockfish WASM (depth ${depth}). Lower ACPL indicates stronger play.`
      : `Evaluated with local Minimax (depth ${depth}). Scores are approximate; Stockfish WASM will provide deeper tactical analysis once approved.`;

  return {
    engineBackend: backend,
    engineDepth: depth,
    totalPlies,
    analyzedPlies: moves.length,
    whiteAcpl: whiteCount ? Math.round(whiteCplSum / whiteCount) : null,
    blackAcpl: blackCount ? Math.round(blackCplSum / blackCount) : null,
    whiteCounts,
    blackCounts,
    moves,
    evalHistory,
    cancelled,
    disclaimer,
  };
}
