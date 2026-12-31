import type { Chess, Move, Square } from "chess.js";
import { normalizeTranscript } from "./nlp";

const names: Record<string, string> = {
  p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king",
};
export const colorName = (color: string) => color === "w" ? "White" : "Black";
export const spokenSquare = (square: string) => square.split("").join(" ");

export function positionStatus(game: Chess): string {
  const turn = colorName(game.turn());
  if (game.isCheckmate()) return `Checkmate. ${colorName(game.turn() === "w" ? "b" : "w")} wins.`;
  if (game.isStalemate()) return "Stalemate. The game is drawn.";
  if (game.isDraw()) return "The game is drawn.";
  return game.isCheck() ? `${turn} is in check. ${turn} to move.` : `${turn} to move.`;
}

export function spokenMove(move: Move): string {
  const side = colorName(move.color);
  if (move.san.startsWith("O-O-O")) return `${side} castles queenside.`;
  if (move.san.startsWith("O-O")) return `${side} castles kingside.`;
  const captured = move.captured ? `, capturing a ${names[move.captured]}` : "";
  const promoted = move.promotion ? `, promoting to ${names[move.promotion]}` : "";
  return `${side} ${names[move.piece]} from ${spokenSquare(move.from)} to ${spokenSquare(move.to)}${captured}${promoted}.`;
}

const rankNumbers: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8",
};

type Query =
  | { kind: "board" | "turn" | "last" | "history" | "help" | "status" }
  | { kind: "rank"; rank: string }
  | { kind: "square" | "legal"; square: Square }
  | { kind: "king"; color: "w" | "b" | "my" };

// Read-only questions must be exact, and only the primary transcript is used.
export function parseAssistance(raw: string): Query | null {
  const text = normalizeTranscript(raw).replace(/^please\s+/, "").replace(/\s+please$/, "");
  if (/^(describe (the )?board|read (the )?board|board position)$/.test(text)) return { kind: "board" };
  if (/^(whose turn is it|whose turn is|whose turn|who moves next|turn)$/.test(text)) return { kind: "turn" };
  if (/^(repeat (the )?last move|last move|what was the last move)$/.test(text)) return { kind: "last" };
  if (/^(read (the )?history|read moves|move history|history)$/.test(text)) return { kind: "history" };
  if (/^(help|voice help|available commands)$/.test(text)) return { kind: "help" };
  if (/^(game status|status|am i in check)$/.test(text)) return { kind: "status" };
  const rank = text.match(/^(?:describe|read) rank ([1-8]|one|two|three|four|five|six|seven|eight)$/);
  if (rank) return { kind: "rank", rank: rankNumbers[rank[1]] || rank[1] };
  const square = text.match(/^(?:(?:what is|what's) (?:on|at)|describe square|read square) ([a-h][1-8])$/);
  if (square) return { kind: "square", square: square[1] as Square };
  const legal = text.match(/^(?:legal moves (?:from|for)|possible moves from|moves from) ([a-h][1-8])$/);
  if (legal) return { kind: "legal", square: legal[1] as Square };
  const king = text.match(/^(?:(?:where is|where) (?:the )?|(?:is )?)(my|white|black) king$/);
  if (king) return { kind: "king", color: king[1] === "white" ? "w" : king[1] === "black" ? "b" : "my" };
  return null;
}

function describeRank(game: Chess, rank: string): string {
  const pieces = [];
  for (const file of "abcdefgh") {
    const square = (file + rank) as Square;
    const piece = game.get(square);
    if (piece) pieces.push(`${spokenSquare(square)}, ${colorName(piece.color)} ${names[piece.type]}`);
  }
  return `Rank ${rank}: ${pieces.length ? pieces.join("; ") : "empty"}.`;
}

export function answerAssistance(game: Chess, query: Query, myColor: "w" | "b"): string {
  switch (query.kind) {
    case "help": return "Ask: describe the board, describe rank four, what is on E four, where is my king, whose turn is it, legal moves from F three, repeat last move, read history, or game status. To move, say knight to F three, or E two to E four. Say undo or new game to control the game.";
    case "status":
    case "turn": return positionStatus(game);
    case "rank": return describeRank(game, query.rank);
    case "board": return positionStatus(game) + " " + Array.from({length: 8}, (_, i) => describeRank(game, String(8 - i))).join(" ");
    case "square": {
      const piece = game.get(query.square);
      return `${spokenSquare(query.square)} is ${piece ? `occupied by a ${colorName(piece.color)} ${names[piece.type]}` : "empty"}.`;
    }
    case "king": {
      const color = query.color === "my" ? myColor : query.color;
      for (const row of game.board()) {
        for (const piece of row) {
          if (piece?.type === "k" && piece.color === color) return `${colorName(color)} king is on ${spokenSquare(piece.square)}.`;
        }
      }
      return "King not found.";
    }
    case "legal": {
      if (game.isGameOver()) return positionStatus(game);
      const piece = game.get(query.square);
      if (!piece) return `${spokenSquare(query.square)} is empty.`;
      if (piece.color !== game.turn()) return `${colorName(game.turn())} to move. The piece on ${spokenSquare(query.square)} is ${colorName(piece.color)}.`;
      const moves = game.moves({ square: query.square, verbose: true });
      const destinations = [...new Set(moves.map(move => spokenSquare(move.to)))];
      return destinations.length ? `${colorName(piece.color)} ${names[piece.type]} on ${spokenSquare(query.square)} can move to ${destinations.join(", ")}.` : `No legal moves from ${spokenSquare(query.square)}.`;
    }
    case "last":
    case "history": {
      const moves = game.history({ verbose: true });
      const recent = moves.slice(query.kind === "last" ? -1 : -5);
      return recent.length ? recent.map(spokenMove).join(" ") : "No moves have been played yet.";
    }
  }
}
