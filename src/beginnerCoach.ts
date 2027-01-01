import { Chess } from "chess.js";
import type { Move } from "chess.js";
import { findBestMove } from "./ChessEngine";

import type { EngineDifficulty } from "./engine/types";
import { ENGINE_DIFFICULTIES } from "./engine/types";

export type Difficulty = EngineDifficulty;
export const DIFFICULTY_DEPTH: Record<Difficulty, number> = {
  easy: ENGINE_DIFFICULTIES.easy.depth,
  medium: ENGINE_DIFFICULTIES.medium.depth,
  hard: ENGINE_DIFFICULTIES.hard.depth,
  expert: ENGINE_DIFFICULTIES.expert.depth,
};
export type CoachCommand =
  | { kind: "hint" | "hide" | "last" | "opening" | "castle" | "check" | "tactics" | "promotion" | "rules" | "help" }
  | { kind: "hints"; enabled: boolean }
  | { kind: "difficulty"; difficulty: Difficulty };

const names: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const value: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const COACH_HELP = "Say give me a hint, explain last move, opening tips, chess rules, what is castling, what is checkmate, tactics, or hints off. You can also set easy, medium, hard, or expert difficulty.";

export function parseCoach(input: string): CoachCommand | null {
  const t = input.toLowerCase().replace(/[.,?!]/g, "").replace(/\s+/g, " ").trim();
  if (/^(hint|give me a hint|show hint|show me a hint|suggest a move|what should i do|what should i play|what next|whats next|recommend a move|help me find a move|any tip|give me a tip)$/.test(t)) return { kind: "hint" };
  if (/^(hide hint|clear hint)$/.test(t)) return { kind: "hide" };
  if (/^(hints on|enable hints|hints off|disable hints)$/.test(t)) return { kind: "hints", enabled: /on$|^enable/.test(t) };
  const difficulty = t.match(/^(?:(?:set|choose) )?(?:difficulty )?(easy|medium|hard|expert)(?: difficulty)?$/);
  if (difficulty) return { kind: "difficulty", difficulty: difficulty[1] as Difficulty };
  if (/^(explain (?:the |that )?(?:last|previous|latest)(?: move)?|last move|previous move|why this move|explain move|explain that)$/.test(t)) return { kind: "last" };
  if (/^(opening tips|opening principles|how to start|how should i start|how to open)$/.test(t)) return { kind: "opening" };
  if (/^(what is castling|explain castling|how to castle|how do i castle)$/.test(t)) return { kind: "castle" };
  if (/^(what is check|what is checkmate|explain checkmate|explain check)$/.test(t)) return { kind: "check" };
  if (/^(tactics|tactical tips|teach me tactics|what is a fork)$/.test(t)) return { kind: "tactics" };
  if (/^(what is promotion|explain promotion|pawn promotion)$/.test(t)) return { kind: "promotion" };
  if (/^(chess rules|how to play chess|teach me chess|rules)$/.test(t)) return { kind: "rules" };
  if (/^(coach help|learning help)$/.test(t)) return { kind: "help" };
  return null;
}

// Explanations describe observable legal chess facts, not an invented engine line.
export function explainMove(game: Chess, move: Move): string {
  const color = move.color === "w" ? "White" : "Black";
  const start = color + " " + names[move.piece] + " played " + move.san + " (" + move.from + " to " + move.to + ").";
  if (game.isCheckmate()) return start + " This is checkmate: the king is attacked and no legal escape exists.";
  if (game.isDraw()) return start + " The game ended in a draw.";
  const details: string[] = [];
  if (move.san.startsWith("O-O")) details.push("Castling can improve king safety and brings the rook toward the center.");
  if (move.captured) details.push("It captures a " + names[move.captured] + ".");
  if (move.promotion) details.push("The pawn promotes to a " + names[move.promotion] + ".");
  if (game.isCheck()) details.push("It gives check, so the opponent must respond.");
  const threats = game.moves({ verbose: true }).filter(reply => reply.to === move.to && reply.captured);
  if (threats.length) {
    const reply = threats.find(r => value[r.piece] < value[move.promotion || move.piece]) || threats[0];
    details.push("Watch out: the opponent can legally capture the moved piece with " + reply.san + ". Check whether it is defended before exchanging.");
  }
  if (["d4", "e4", "d5", "e5"].includes(move.to)) details.push("It occupies a central square.");
  if ((move.piece === "n" || move.piece === "b") && move.from[1] === (move.color === "w" ? "1" : "8"))
    details.push("It develops a minor piece from the back rank.");
  return start + " " + (details.join(" ") || "Consider king safety, central control and whether the piece has a useful next move.");
}

export function suggestMove(game: Chess): { move: Move; text: string } | null {
  if (game.isGameOver()) return null;
  const key = findBestMove(game.fen(), 2, 400);
  const move = game.moves({ verbose: true }).find(m => m.from + m.to === key && (!m.promotion || m.promotion === "q"));
  if (!move) return null;
  const after = new Chess(game.fen());
  after.move(move.san);
  return { move, text: "Consider " + move.san + ". " + explainMove(after, move) + " This is a local engine suggestion, not a guaranteed best move." };
}

export function lesson(command: CoachCommand): string {
  switch (command.kind) {
    case "opening": return "Develop knights and bishops, contest the center with pawns, castle when legal, and avoid moving the same piece repeatedly without a reason.";
    case "castle": return "Castling is a king and rook move. Neither piece may have moved, the path must be clear, and the king cannot start in check, cross an attacked square, or finish in check. Say castle king side or castle queen side.";
    case "check": return "Check means a king is under attack. You must escape by moving the king, capturing the attacker or blocking the attack when possible. Checkmate means none of those legal responses exists.";
    case "tactics": return "A fork attacks two targets at once; a pin restricts a piece because moving it exposes a more valuable target; a skewer attacks a valuable piece with another behind it. Before moving, look for checks, captures and threats.";
    case "promotion": return "A pawn reaching the opposite back rank must become a queen, rook, bishop or knight. A queen is usually the strongest choice, but underpromotion can sometimes be better.";
    case "rules": return "Pawns move forward and capture diagonally. Knights jump in an L shape; bishops move diagonally; rooks move straight; queens combine both; kings move one square. Never leave your own king in check. Win by checkmate.";
    default: return COACH_HELP;
  }
}
