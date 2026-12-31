// Pure UCI protocol parser and centipawn-loss / mate-score math.
// Ready for Stockfish WASM integration without any React or Worker dependencies.

import type { EngineScore, MoveClassification } from "./types";

export const MATE_BASE_CP = 10000;
export const MATE_STEP_CP = 10;

export interface ParsedUciInfo {
  depth?: number;
  multipv?: number;
  score?: EngineScore; // Raw side-to-move perspective from UCI
  pv?: string[];
}

export interface ParsedUciBestMove {
  bestMove: string | null;
  ponder: string | null;
}

/** Parse a UCI `info ...` line emitted by Stockfish or compatible engines. */
export function parseUciInfoLine(line: string): ParsedUciInfo | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("info ")) return null;

  const tokens = trimmed.split(/\s+/);
  const result: ParsedUciInfo = {};

  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i];

    if (token === "depth" && i + 1 < tokens.length) {
      const value = Number.parseInt(tokens[++i], 10);
      if (Number.isInteger(value) && value >= 0) result.depth = value;
    } else if (token === "multipv" && i + 1 < tokens.length) {
      const value = Number.parseInt(tokens[++i], 10);
      if (Number.isInteger(value) && value >= 1) result.multipv = value;
    } else if (token === "score" && i + 2 < tokens.length) {
      const kind = tokens[i + 1];
      const rawValue = Number.parseInt(tokens[i + 2], 10);
      if ((kind === "cp" || kind === "mate") && Number.isInteger(rawValue)) {
        result.score = { type: kind, value: rawValue };
        i += 2;
      }
    } else if (token === "pv") {
      const pv = tokens
        .slice(i + 1)
        .filter((move) => /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(move));
      if (pv.length > 0) result.pv = pv;
      break;
    }
  }

  return Object.keys(result).length > 0 ? result : null;
}

/** Parse a UCI `bestmove <move> [ponder <move>]` line. */
export function parseUciBestMoveLine(line: string): ParsedUciBestMove | null {
  const match = line
    .trim()
    .match(/^bestmove\s+(\(none\)|0000|[a-h][1-8][a-h][1-8][qrbn]?)(?:\s+ponder\s+([a-h][1-8][a-h][1-8][qrbn]?))?/);
  if (!match) return null;

  const bestMove =
    match[1] === "(none)" || match[1] === "0000" ? null : match[1];
  const ponder = match[2] || null;
  return { bestMove, ponder };
}

/**
 * Convert a UCI side-to-move score into White's perspective.
 * Stockfish reports scores from the side to move; White stays unchanged, Black flips sign.
 */
export function normalizeScoreToWhite(
  score: EngineScore,
  sideToMove: "w" | "b"
): EngineScore {
  if (sideToMove === "w") return { ...score };
  return { type: score.type, value: score.value === 0 ? 0 : -score.value };
}

/**
 * Map a centipawn or mate score into a single comparable centipawn scale
 * (capped so mate-in-1 > mate-in-2 > any material advantage).
 */
export function scoreToComparableCp(score: EngineScore): number {
  if (score.type === "cp") {
    return Math.max(-MATE_BASE_CP + 1000, Math.min(MATE_BASE_CP - 1000, score.value));
  }

  const distance = Math.min(99, Math.max(0, Math.abs(score.value)));
  if (score.value === 0) {
    // Mate already delivered; caller determines side from context if needed.
    return 0;
  }
  const magnitude = MATE_BASE_CP - distance * MATE_STEP_CP;
  return score.value > 0 ? magnitude : -magnitude;
}

/**
 * Convert a White-perspective score into the moving side's perspective.
 */
export function scoreForMover(
  whiteScore: EngineScore,
  moverColor: "w" | "b"
): number {
  const whiteCp = scoreToComparableCp(whiteScore);
  return moverColor === "w" ? whiteCp : -whiteCp;
}

/**
 * Compute non-negative Centipawn Loss (CPL) for a played move.
 * Compares the best available position evaluation before the move against the
 * resulting position evaluation after the move, both from the mover's perspective.
 */
export function computeCentipawnLoss(
  bestWhiteScore: EngineScore,
  afterWhiteScore: EngineScore,
  moverColor: "w" | "b"
): number {
  const bestForMover = scoreForMover(bestWhiteScore, moverColor);
  const actualForMover = scoreForMover(afterWhiteScore, moverColor);
  return Math.max(0, Math.round(bestForMover - actualForMover));
}

/** Classify a move from its genuine centipawn loss (no invented percentages). */
export function classifyCentipawnLoss(cpl: number): MoveClassification {
  if (cpl <= 10) return "best";
  if (cpl <= 35) return "excellent";
  if (cpl <= 85) return "good";
  if (cpl <= 175) return "inaccuracy";
  if (cpl <= 320) return "mistake";
  return "blunder";
}

/** Format a White-perspective score for concise UI/screen-reader output. */
export function formatEngineScore(score: EngineScore): string {
  if (score.type === "mate") {
    if (score.value === 0) return "#";
    return score.value > 0 ? `M${score.value}` : `-M${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  return `${pawns >= 0 ? "+" : ""}${pawns.toFixed(2)}`;
}
