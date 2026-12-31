// Reusable, UI-independent typed contracts for future Agentic AI coaching tools.
// No LLM integration is implemented in this milestone; these interfaces keep the
// chess intelligence layer cleanly decoupled from React and ready for extraction.

import type { EngineEvalResult, EngineScore, GameAnalysisResult, MoveAnalysis } from "./types";

export type TacticalMotifKind =
  | "fork"
  | "pin"
  | "skewer"
  | "discovered_attack"
  | "hanging_piece"
  | "mate_threat"
  | "back_rank_weakness";

export interface TacticalMotif {
  kind: TacticalMotifKind;
  side: "w" | "b";
  attackerSquare?: string;
  targetSquares: string[];
  description: string;
}

export interface PositionSummary {
  fen: string;
  sideToMove: "w" | "b";
  phase: "opening" | "middlegame" | "endgame";
  materialDeltaCp: number;
  inCheck: boolean;
  isGameOver: boolean;
  legalMoveCount: number;
  castlingRights: string;
  lastMoveSan?: string;
  motifs: TacticalMotif[];
}

export interface CoachingContext {
  fen: string;
  playerColor: "w" | "b";
  mode: string;
  recentMovesSan: string[];
  position?: PositionSummary;
  evaluation?: EngineEvalResult;
  lastAnalysis?: MoveAnalysis;
  gameAnalysis?: GameAnalysisResult;
}

export interface AgentToolResult<T> {
  ok: boolean;
  tool: string;
  data?: T;
  error?: string;
  groundedFacts: string[];
}

export interface ChessToolDefinition<TInput = unknown, TOutput = unknown> {
  readonly name: string;
  readonly description: string;
  readonly readOnly: boolean;
  execute(input: TInput): Promise<AgentToolResult<TOutput>>;
}

export interface AgentToolRegistry {
  getPositionSummary: ChessToolDefinition<{ fen: string }, PositionSummary>;
  evaluatePosition: ChessToolDefinition<{ fen: string; depth?: number }, EngineEvalResult>;
  explainMove: ChessToolDefinition<{ beforeFen: string; moveSan: string }, { explanation: string; evalAfter?: EngineScore }>;
  listTools(): readonly string[];
}
