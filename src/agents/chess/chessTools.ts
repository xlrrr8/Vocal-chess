// Deterministic, chess.js + Stockfish-grounded tool definitions.
// Uses a bounded FEN-keyed evaluation cache to prevent redundant engine calls.

import { Chess } from "chess.js";
import type { Move, PieceSymbol, Square } from "chess.js";
import type { EngineEvalResult, EngineProvider } from "../../engine/types";
import { formatEngineScore } from "../../engine/uciParser";
import type { PositionSummary, TacticalMotif } from "../../engine/agentInterfaces";
import { answerAssistance, parseAssistance } from "../../voiceAssistance";
import type { LearningProfile } from "../../learning/learningProfile";
import type { Tool } from "../core/types";
import type { PieceStatusItem, ThreatSummary } from "./types";

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

const COLOR_NAME = (c: "w" | "b") => (c === "w" ? "White" : "Black");

function getPhase(game: Chess): "opening" | "middlegame" | "endgame" {
  let nonPawnMaterial = 0;
  for (const row of game.board()) {
    for (const p of row) {
      if (p && p.type !== "p" && p.type !== "k") {
        nonPawnMaterial += PIECE_VALUES[p.type];
      }
    }
  }
  const ply = game.history().length;
  if (nonPawnMaterial <= 22) return "endgame";
  if (ply <= 14 && nonPawnMaterial >= 50) return "opening";
  return "middlegame";
}

function getMaterialDeltaCp(game: Chess): number {
  let score = 0;
  for (const row of game.board()) {
    for (const p of row) {
      if (!p || p.type === "k") continue;
      score += (p.color === "w" ? 1 : -1) * PIECE_VALUES[p.type] * 100;
    }
  }
  return score;
}

function analyzeThreatsForFen(fen: string): ThreatSummary {
  const game = new Chess(fen);
  const turn = game.turn();
  const opp: "w" | "b" = turn === "w" ? "b" : "w";

  const hangingPieces: ThreatSummary["hangingPieces"] = [];
  for (const row of game.board()) {
    for (const piece of row) {
      if (!piece || piece.type === "k") continue;
      const enemy: "w" | "b" = piece.color === "w" ? "b" : "w";
      const attacked = game.isAttacked(piece.square, enemy);
      const defended = game.isAttacked(piece.square, piece.color);
      if (attacked && !defended) {
        hangingPieces.push({
          square: piece.square,
          color: piece.color,
          piece: piece.type,
          value: PIECE_VALUES[piece.type],
        });
      }
    }
  }

  // Detect simple forks from legal moves of the side to move (attacking >= 2 higher-value or undefended pieces).
  const forks: ThreatSummary["forks"] = [];
  const moves = game.moves({ verbose: true });
  const checksAvailable: string[] = [];
  const immediateCaptures: ThreatSummary["immediateCaptures"] = [];

  for (const m of moves) {
    if (m.captured) {
      immediateCaptures.push({
        san: m.san,
        from: m.from,
        to: m.to,
        captures: m.captured,
      });
    }
    if (m.san.includes("+") || m.san.includes("#")) {
      checksAvailable.push(m.san);
    }
    // Lightweight fork check for knights/pawns/queens (capped to keep fast).
    if (forks.length < 3 && (m.piece === "n" || m.piece === "p" || m.piece === "q")) {
      const after = new Chess(fen);
      try {
        after.move(m);
        const valuableTargets: string[] = [];
        for (const row of after.board()) {
          for (const target of row) {
            if (!target || target.color !== opp) continue;
            if (target.type === "p") continue;
            if (after.isAttacked(target.square, turn)) {
              const targetDefended = after.isAttacked(target.square, opp);
              if (target.type === "k" || !targetDefended || PIECE_VALUES[target.type] > PIECE_VALUES[m.piece]) {
                // Confirm the moved piece itself attacks the target
                const attackers = after.attackers(target.square, turn);
                if (attackers.includes(m.to as Square)) {
                  valuableTargets.push(`${PIECE_NAMES[target.type]} on ${target.square}`);
                }
              }
            }
          }
        }
        if (valuableTargets.length >= 2) {
          forks.push({
            from: m.san,
            color: turn,
            piece: m.piece,
            targets: valuableTargets.slice(0, 3),
          });
        }
      } catch {
        // Ignore unexpected chess.js errors.
      }
    }
  }

  return {
    sideInCheck: game.isCheck() ? turn : null,
    hangingPieces: hangingPieces.sort((a, b) => b.value - a.value),
    forks,
    immediateCaptures: immediateCaptures.sort(
      (a, b) => PIECE_VALUES[b.captures] - PIECE_VALUES[a.captures]
    ),
    checksAvailable: checksAvailable.slice(0, 6),
  };
}

export class EvaluationCache {
  private readonly maxEntries: number;
  private readonly cache = new Map<string, EngineEvalResult>();

  constructor(maxEntries = 64) {
    this.maxEntries = maxEntries;
  }

  get(key: string): EngineEvalResult | undefined {
    const found = this.cache.get(key);
    if (!found) return undefined;
    // Refresh insertion order (LRU).
    this.cache.delete(key);
    this.cache.set(key, found);
    return found;
  }

  set(key: string, value: EngineEvalResult): void {
    if (this.cache.has(key)) this.cache.delete(key);
    this.cache.set(key, value);
    if (this.cache.size > this.maxEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
  }

  clear(): void {
    this.cache.clear();
  }
}

export interface ChessToolBundle {
  tools: Tool<any, any>[];
  evalCache: EvaluationCache;
}

export function createChessTools(getEngine: () => EngineProvider | null): ChessToolBundle {
  const evalCache = new EvaluationCache(64);

  const getPositionSummaryTool: Tool<{ fen: string; lastMoveSan?: string }, PositionSummary> = {
    name: "get_position_summary",
    description: "Compute verified material, phase, castling rights, check status, and tactical motifs for a FEN.",
    readOnly: true,
    async execute(input) {
      try {
        const game = new Chess(input.fen);
        const threats = analyzeThreatsForFen(input.fen);
        const motifs: TacticalMotif[] = [];

        for (const h of threats.hangingPieces.slice(0, 3)) {
          motifs.push({
            kind: "hanging_piece",
            side: h.color,
            targetSquares: [h.square],
            description: `${COLOR_NAME(h.color)} ${PIECE_NAMES[h.piece]} on ${h.square} is undefended and attacked.`,
          });
        }
        for (const f of threats.forks.slice(0, 2)) {
          motifs.push({
            kind: "fork",
            side: f.color,
            targetSquares: [],
            description: `${f.from} creates a potential fork attacking ${f.targets.join(" and ")}.`,
          });
        }

        const summary: PositionSummary = {
          fen: input.fen,
          sideToMove: game.turn(),
          phase: getPhase(game),
          materialDeltaCp: getMaterialDeltaCp(game),
          inCheck: game.isCheck(),
          isGameOver: game.isGameOver(),
          legalMoveCount: game.moves().length,
          castlingRights: game.fen().split(" ")[2] || "-",
          lastMoveSan: input.lastMoveSan,
          motifs,
        };

        const matPawns = (summary.materialDeltaCp / 100).toFixed(1);
        const facts = [
          `${COLOR_NAME(summary.sideToMove)} to move in the ${summary.phase}.`,
          summary.materialDeltaCp === 0
            ? "Material is equal."
            : `Material balance is ${summary.materialDeltaCp > 0 ? "White +" : "Black +"}${Math.abs(Number(matPawns))}.`,
          summary.inCheck ? `${COLOR_NAME(summary.sideToMove)} is in check.` : `${summary.legalMoveCount} legal moves available.`,
        ];

        return { ok: true, tool: "get_position_summary", data: summary, groundedFacts: facts };
      } catch (error) {
        return {
          ok: false,
          tool: "get_position_summary",
          error: error instanceof Error ? error.message : "Invalid position",
          groundedFacts: [],
        };
      }
    },
  };

  const detectThreatsTool: Tool<{ fen: string }, ThreatSummary> = {
    name: "detect_threats_and_tactics",
    description: "Deterministically detect hanging pieces, simple forks, immediate captures, and checks.",
    readOnly: true,
    async execute(input) {
      try {
        const threats = analyzeThreatsForFen(input.fen);
        const facts: string[] = [];
        if (threats.sideInCheck) {
          facts.push(`${COLOR_NAME(threats.sideInCheck)} is currently in check.`);
        }
        for (const h of threats.hangingPieces.slice(0, 3)) {
          facts.push(`${COLOR_NAME(h.color)} ${PIECE_NAMES[h.piece]} on ${h.square} is undefended and attacked.`);
        }
        for (const f of threats.forks.slice(0, 2)) {
          facts.push(`Candidate fork: ${f.from} attacks ${f.targets.join(" and ")}.`);
        }
        if (threats.checksAvailable.length) {
          facts.push(`Checking moves available: ${threats.checksAvailable.slice(0, 3).join(", ")}.`);
        }
        if (!facts.length) {
          facts.push("No hanging pieces, forced checks, or obvious forks detected right now.");
        }
        return { ok: true, tool: "detect_threats_and_tactics", data: threats, groundedFacts: facts };
      } catch (error) {
        return {
          ok: false,
          tool: "detect_threats_and_tactics",
          error: error instanceof Error ? error.message : "Threat scan failed",
          groundedFacts: [],
        };
      }
    },
  };

  const getPieceStatusTool: Tool<{ fen: string; color: "w" | "b"; piece: PieceSymbol }, PieceStatusItem[]> = {
    name: "get_piece_status",
    description: "Inspect all pieces of a given type and color: location, legal moves, attacked/defended status.",
    readOnly: true,
    async execute(input) {
      try {
        const game = new Chess(input.fen);
        const enemy: "w" | "b" = input.color === "w" ? "b" : "w";
        const items: PieceStatusItem[] = [];

        for (const row of game.board()) {
          for (const sq of row) {
            if (!sq || sq.color !== input.color || sq.type !== input.piece) continue;
            const legal =
              game.turn() === input.color
                ? game.moves({ square: sq.square, verbose: true }).map((m) => m.to)
                : [];
            items.push({
              square: sq.square,
              piece: sq.type,
              color: sq.color,
              legalDestinations: Array.from(new Set(legal)),
              attackedByOpponent: game.isAttacked(sq.square, enemy),
              defendedByOwn: game.isAttacked(sq.square, input.color),
            });
          }
        }

        const facts = items.length
          ? items.map((item) => {
              const safety = item.attackedByOpponent
                ? item.defendedByOwn
                  ? "attacked (defended)"
                  : "UNDEFENDED and attacked"
                : "safe";
              const moves =
                game.turn() === input.color
                  ? item.legalDestinations.length
                    ? `can move to ${item.legalDestinations.slice(0, 6).join(", ")}`
                    : "no legal moves"
                  : "not your turn";
              return `${COLOR_NAME(item.color)} ${PIECE_NAMES[item.piece]} on ${item.square}: ${safety}, ${moves}.`;
            })
          : [`No ${COLOR_NAME(input.color)} ${PIECE_NAMES[input.piece]} remains on the board.`];

        return { ok: true, tool: "get_piece_status", data: items, groundedFacts: facts };
      } catch (error) {
        return {
          ok: false,
          tool: "get_piece_status",
          error: error instanceof Error ? error.message : "Piece lookup failed",
          groundedFacts: [],
        };
      }
    },
  };

  const explainMoveFactsTool: Tool<
    { beforeFen: string; move: Move; simple?: boolean },
    { explanation: string; simpleExplanation: string }
  > = {
    name: "explain_move_facts",
    description: "Produce deterministic, verified factual explanation of a chess move.",
    readOnly: true,
    async execute(input) {
      try {
        const after = new Chess(input.beforeFen);
        const applied = after.move({
          from: input.move.from,
          to: input.move.to,
          ...(input.move.promotion ? { promotion: input.move.promotion } : {}),
        });
        if (!applied) {
          return { ok: false, tool: "explain_move_facts", error: "Illegal move for position", groundedFacts: [] };
        }
        const side = COLOR_NAME(applied.color);
        const piece = PIECE_NAMES[applied.piece];
        const facts: string[] = [
          `${side} played ${applied.san} (${piece} from ${applied.from} to ${applied.to}).`,
        ];
        const simpleParts: string[] = [`${side} moved a ${piece} to ${applied.to}.`];

        if (after.isCheckmate()) {
          facts.push("Checkmate — the game is over.");
          simpleParts.push("That's checkmate, so the game ends.");
        } else if (after.isDraw()) {
          facts.push("The game ended in a draw.");
          simpleParts.push("It's a draw.");
        } else {
          if (applied.san.startsWith("O-O")) {
            facts.push("Castling tucks the king away and activates the rook.");
            simpleParts.push("That's castling, which protects the king.");
          }
          if (applied.captured) {
            facts.push(`It captured a ${PIECE_NAMES[applied.captured]}.`);
            simpleParts.push(`It took a ${PIECE_NAMES[applied.captured]}.`);
          }
          if (applied.promotion) {
            facts.push(`The pawn promoted to a ${PIECE_NAMES[applied.promotion]}.`);
            simpleParts.push(`The pawn turned into a ${PIECE_NAMES[applied.promotion]}.`);
          }
          if (after.isCheck()) {
            facts.push("It gives check to the opponent's king.");
            simpleParts.push("The other king is in check.");
          }
          const enemy: "w" | "b" = applied.color === "w" ? "b" : "w";
          const attacked = after.isAttacked(applied.to as Square, enemy);
          const defended = after.isAttacked(applied.to as Square, applied.color);
          if (attacked && !defended) {
            facts.push(`Warning: the ${piece} on ${applied.to} is undefended and can be attacked.`);
            simpleParts.push(`Be careful — that ${piece} is not protected.`);
          }
          if (["d4", "e4", "d5", "e5"].includes(applied.to)) {
            facts.push("It contests the center of the board and gives neighboring pieces more space.");
            simpleParts.push("It helps control the middle of the board.");
          }
          if ((applied.piece === "n" || applied.piece === "b") && applied.from[1] === (applied.color === "w" ? "1" : "8")) {
            facts.push(`It develops the ${piece} off the back rank toward active squares.`);
            simpleParts.push(`It brings your ${piece} into the game.`);
          }
          if (applied.piece === "p" && (applied.to === "e4" || applied.to === "d4" || applied.to === "e5" || applied.to === "d5")) {
            facts.push("Moving this central pawn also opens diagonals for your bishop and queen.");
          }
          const matCp = getMaterialDeltaCp(after);
          const phase = getPhase(after);
          if (matCp === 0) {
            facts.push(`We are in the ${phase} with equal material.`);
          } else {
            facts.push(
              `In this ${phase}, ${matCp > 0 ? "White" : "Black"} is ahead by ${(Math.abs(matCp) / 100).toFixed(1)} pawns of material.`
            );
          }
          if (attacked && defended) {
            facts.push(`The ${piece} on ${applied.to} is attacked, but currently defended.`);
          }
        }

        return {
          ok: true,
          tool: "explain_move_facts",
          data: {
            explanation: facts.join(" "),
            simpleExplanation: simpleParts.join(" "),
          },
          groundedFacts: facts,
        };
      } catch (error) {
        return {
          ok: false,
          tool: "explain_move_facts",
          error: error instanceof Error ? error.message : "Could not explain move",
          groundedFacts: [],
        };
      }
    },
  };

  const evaluatePositionTool: Tool<
    { fen: string; depth?: number; budgetMs?: number; multiPv?: number },
    { evalResult: EngineEvalResult; bestMoveSan: string | null }
  > = {
    name: "evaluate_position",
    description: "Evaluate a FEN with Stockfish WASM (or fallback engine), supporting MultiPV and FEN caching.",
    readOnly: true,
    async execute(input, ctx) {
      const provider = getEngine();
      if (!provider) {
        return {
          ok: false,
          tool: "evaluate_position",
          error: "Engine is not available",
          groundedFacts: [],
        };
      }
      const depth = input.depth ?? (provider.kind === "stockfish-wasm" ? 8 : 2);
      const multiPv = Math.max(1, Math.min(5, Math.round(input.multiPv ?? 1)));
      const cacheKey = `${input.fen}|d=${depth}|mpv=${multiPv}`;
      const cached = evalCache.get(cacheKey);
      if (cached) {
        const bestMoveSan = uciToSan(input.fen, cached.bestMove);
        return {
          ok: true,
          tool: "evaluate_position",
          cached: true,
          data: { evalResult: cached, bestMoveSan },
          groundedFacts: [
            `Cached evaluation (depth ${cached.depth}): ${formatEngineScore(cached.score)}.`,
            ...(bestMoveSan ? [`Top move: ${bestMoveSan}.`] : []),
          ],
        };
      }

      try {
        const game = new Chess(input.fen);
        if (game.isGameOver()) {
          return {
            ok: false,
            tool: "evaluate_position",
            error: "Position is already over",
            groundedFacts: ["The game is already over."],
          };
        }

        const evalResult = await provider.evaluate({
          fen: input.fen,
          depth,
          budgetMs: input.budgetMs ?? 600,
          skillLevel: 20,
          multiPv,
          timeoutMs: 6000,
          signal: ctx.signal,
        });
        evalCache.set(cacheKey, evalResult);
        const bestMoveSan = uciToSan(input.fen, evalResult.bestMove);
        const facts = [
          `Evaluation (${evalResult.backend}, depth ${evalResult.depth}): ${formatEngineScore(evalResult.score)}.`,
          ...(bestMoveSan ? [`Recommended move: ${bestMoveSan}.`] : []),
        ];
        return {
          ok: true,
          tool: "evaluate_position",
          data: { evalResult, bestMoveSan },
          groundedFacts: facts,
        };
      } catch (error) {
        return {
          ok: false,
          tool: "evaluate_position",
          error: error instanceof Error ? error.message : "Evaluation failed",
          groundedFacts: [],
        };
      }
    },
  };

  const queryBoardTool: Tool<{ fen: string; rawQuery: string; myColor: "w" | "b" }, { answer: string }> = {
    name: "query_board",
    description: "Answer read-only board/square/rank/king/history queries using voiceAssistance.ts.",
    readOnly: true,
    async execute(input) {
      const parsed = parseAssistance(input.rawQuery);
      if (!parsed) {
        return { ok: false, tool: "query_board", error: "Unrecognized board query", groundedFacts: [] };
      }
      const game = new Chess(input.fen);
      const answer = answerAssistance(game, parsed, input.myColor);
      return { ok: true, tool: "query_board", data: { answer }, groundedFacts: [answer] };
    },
  };

  const getLearningSummaryTool: Tool<
    { profile?: LearningProfile },
    {
      enabled: boolean;
      hasHistory: boolean;
      gamesPlayed: number;
      solvedExercises: number;
      blunders: number;
      mistakes: number;
      inaccuracies: number;
      savedMistakeCount: number;
      topOpening: string | null;
      topWeakness: string | null;
      recommendedCategory: "mistake_revision" | "tactical" | "opening";
    }
  > = {
    name: "get_learning_summary",
    description: "Read-only minimized summary of the player's local LearningProfile (no raw FENs or PII).",
    readOnly: true,
    async execute(input) {
      const p = input.profile;
      if (!p || !p.enabled) {
        return {
          ok: true,
          tool: "get_learning_summary",
          data: {
            enabled: Boolean(p?.enabled),
            hasHistory: false,
            gamesPlayed: 0,
            solvedExercises: 0,
            blunders: 0,
            mistakes: 0,
            inaccuracies: 0,
            savedMistakeCount: 0,
            topOpening: null,
            topWeakness: null,
            recommendedCategory: "tactical",
          },
          groundedFacts: [
            p && !p.enabled
              ? "Local learning history tracking is currently disabled."
              : "No recorded games or learning history are available yet.",
          ],
        };
      }

      const topOpeningEntry = Object.entries(p.openingHabits).sort((a, b) => b[1] - a[1])[0];
      const topWeaknessEntry = Object.entries(p.recurringWeaknesses).sort((a, b) => b[1] - a[1])[0];
      const hasHistory = p.gamesPlayed > 0 || p.completedExercises.length > 0;
      const recommendedCategory: "mistake_revision" | "tactical" | "opening" =
        p.savedMistakes.length > 0
          ? "mistake_revision"
          : p.commonMistakes.blunder > 0 || p.commonMistakes.mistake > 0
          ? "tactical"
          : "opening";

      const facts: string[] = [];
      if (!hasHistory) {
        facts.push("Not enough recorded game history yet.");
      } else {
        facts.push(`Recorded ${p.gamesPlayed} analyzed game(s) and ${p.completedExercises.length} solved exercise(s).`);
        facts.push(`Recorded errors: ${p.commonMistakes.blunder} blunder(s), ${p.commonMistakes.mistake} mistake(s), ${p.commonMistakes.inaccuracy} inaccuracy/inaccuracies.`);
        if (topOpeningEntry) facts.push(`Most frequent opening move: ${topOpeningEntry[0]} (${topOpeningEntry[1]}x).`);
        if (topWeaknessEntry) facts.push(`Most common recorded weakness: ${topWeaknessEntry[0]} (${topWeaknessEntry[1]}x).`);
      }

      return {
        ok: true,
        tool: "get_learning_summary",
        data: {
          enabled: true,
          hasHistory,
          gamesPlayed: p.gamesPlayed,
          solvedExercises: p.completedExercises.length,
          blunders: p.commonMistakes.blunder,
          mistakes: p.commonMistakes.mistake,
          inaccuracies: p.commonMistakes.inaccuracy,
          savedMistakeCount: p.savedMistakes.length,
          topOpening: topOpeningEntry?.[0] ?? null,
          topWeakness: topWeaknessEntry?.[0] ?? null,
          recommendedCategory,
        },
        groundedFacts: facts,
      };
    },
  };

  return {
    tools: [
      getPositionSummaryTool,
      detectThreatsTool,
      getPieceStatusTool,
      explainMoveFactsTool,
      evaluatePositionTool,
      queryBoardTool,
      getLearningSummaryTool,
    ],
    evalCache,
  };
}

export function uciToSan(fen: string, uci: string | null): string | null {
  if (!uci || uci.length < 4) return null;
  try {
    const g = new Chess(fen);
    const m = g.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      ...(uci.length >= 5 ? { promotion: uci[4] } : {}),
    });
    return m ? m.san : null;
  } catch {
    return null;
  }
}
