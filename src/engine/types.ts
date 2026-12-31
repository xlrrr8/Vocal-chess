// UI-independent types for the Vocal Chess chess intelligence layer.

export type EngineDifficulty = "easy" | "medium" | "hard" | "expert";

export interface DifficultySettings {
  label: string;
  depth: number; // Target depth for Stockfish WASM
  minimaxDepth: number; // Safe fallback depth for local Minimax
  budgetMs: number;
  stockfishSkill: number;
}

export const ENGINE_DIFFICULTIES: Record<EngineDifficulty, DifficultySettings> = {
  easy: { label: "Easy", depth: 4, minimaxDepth: 1, budgetMs: 400, stockfishSkill: 2 },
  medium: { label: "Medium", depth: 7, minimaxDepth: 2, budgetMs: 650, stockfishSkill: 7 },
  hard: { label: "Hard", depth: 10, minimaxDepth: 3, budgetMs: 1100, stockfishSkill: 13 },
  expert: { label: "Expert", depth: 12, minimaxDepth: 4, budgetMs: 1800, stockfishSkill: 20 },
};

export type EngineBackendKind =
  | "stockfish-wasm"
  | "minimax-worker"
  | "minimax-sync";

export const ENGINE_BACKEND_LABELS: Record<EngineBackendKind, string> = {
  "stockfish-wasm": "Stockfish WASM",
  "minimax-worker": "Local Minimax (Web Worker)",
  "minimax-sync": "Local Minimax (Fallback)",
};

/**
 * Engine evaluation score normalized to White's perspective.
 * Positive favours White; negative favours Black.
 */
export type EngineScore =
  | { type: "cp"; value: number }
  | { type: "mate"; value: number };

export interface EngineCandidateLine {
  multipv: number;
  bestMove: string;
  score: EngineScore; // White perspective
  depth: number;
  pv: string[];
}

export interface EngineEvalRequest {
  fen: string;
  depth: number;
  budgetMs?: number;
  timeoutMs?: number;
  skillLevel?: number;
  multiPv?: number;
  signal?: AbortSignal;
}

export interface EngineEvalResult {
  bestMove: string | null; // UCI coordinate form, e.g. "e2e4" or "e7e8q"
  score: EngineScore; // Always normalized to White's perspective
  depth: number;
  pv: string[];
  candidates?: EngineCandidateLine[]; // Populated when multiPv > 1
  backend: EngineBackendKind;
  elapsedMs: number;
}

export interface EngineProvider {
  readonly kind: EngineBackendKind;
  init(): Promise<void>;
  evaluate(request: EngineEvalRequest): Promise<EngineEvalResult>;
  cancel(): void;
  dispose(): void;
}

export type MoveClassification =
  | "best"
  | "excellent"
  | "good"
  | "inaccuracy"
  | "mistake"
  | "blunder";

export interface MoveAnalysis {
  ply: number;
  moveNumber: number;
  color: "w" | "b";
  san: string;
  uci: string;
  from: string;
  to: string;
  evalBefore: EngineScore; // White POV
  evalAfter: EngineScore; // White POV
  bestMoveUci: string | null;
  bestMoveSan: string | null;
  centipawnLoss: number;
  classification: MoveClassification;
  explanation: string;
}

export interface ClassificationCounts {
  best: number;
  excellent: number;
  good: number;
  inaccuracy: number;
  mistake: number;
  blunder: number;
}

export interface GameAnalysisResult {
  engineBackend: EngineBackendKind;
  engineDepth: number;
  totalPlies: number;
  analyzedPlies: number;
  whiteAcpl: number | null; // Average centipawn loss (null if 0 moves)
  blackAcpl: number | null;
  whiteCounts: ClassificationCounts;
  blackCounts: ClassificationCounts;
  moves: MoveAnalysis[];
  evalHistory: EngineScore[];
  cancelled: boolean;
  disclaimer: string;
}

export interface AnalysisProgress {
  completed: number;
  total: number;
  currentMoveSan?: string;
}
