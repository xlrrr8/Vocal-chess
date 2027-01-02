// Chess-specific snapshot and intent contracts built on top of agents/core.

import type { Move, PieceSymbol } from "chess.js";
import type { CoachCommand, Difficulty } from "../../beginnerCoach";
import type { GameMode } from "../../gameModes";
import type { Control } from "../../handsFreeCommands";
import type { LearningProfile } from "../../learning/learningProfile";
import type { NLPResult } from "../../nlp";

export interface ChessStateSnapshot {
  fen: string;
  history: Move[];
  mode: GameMode;
  playerColor: "w" | "b";
  isAiMode: boolean;
  difficulty: Difficulty;
  hintsEnabled: boolean;
  paused: boolean;
  learningProfile?: LearningProfile;
}

export type AssistanceQueryKind =
  | { kind: "board" | "turn" | "last" | "history" | "help" | "status" }
  | { kind: "rank"; rank: string }
  | { kind: "square" | "legal"; square: string }
  | { kind: "king"; color: "w" | "b" | "my" };

export type ChessIntent =
  | { kind: "confirmation"; decision: "yes" | "no" }
  | { kind: "control"; action: Control }
  | { kind: "move"; result: NLPResult }
  | { kind: "assistance"; query: AssistanceQueryKind }
  | { kind: "coach"; command: CoachCommand }
  | { kind: "analysis_eval" }
  | { kind: "analysis_threats" }
  | { kind: "better_move" }
  | { kind: "compare_moves" }
  | { kind: "king_safety" }
  | { kind: "what_if"; piece?: PieceSymbol }
  | { kind: "soft_hint" }
  | { kind: "explain_mistakes_simple" }
  | { kind: "practice_recommendation" }
  | { kind: "piece_status"; piece: PieceSymbol }
  | { kind: "previous_move"; target: "last" | "player_last" | "opponent_last" }
  | { kind: "illegal_move_reason"; raw: string }
  | { kind: "semantic_question"; raw: string; concepts: string[]; isCompound: boolean; needsClarification: boolean }
  | { kind: "followup_why" }
  | { kind: "followup_repeat" }
  | { kind: "followup_simpler" }
  | { kind: "position_summary" }
  | { kind: "greeting" }
  | { kind: "off_topic"; raw: string }
  | { kind: "unknown"; raw: string };

export interface ThreatSummary {
  sideInCheck: "w" | "b" | null;
  hangingPieces: Array<{ square: string; color: "w" | "b"; piece: PieceSymbol; value: number }>;
  forks: Array<{ from: string; color: "w" | "b"; piece: PieceSymbol; targets: string[] }>;
  immediateCaptures: Array<{ san: string; from: string; to: string; captures: PieceSymbol }>;
  checksAvailable: string[];
}

export interface PieceStatusItem {
  square: string;
  piece: PieceSymbol;
  color: "w" | "b";
  legalDestinations: string[];
  attackedByOpponent: boolean;
  defendedByOwn: boolean;
}
