// Deterministic spatial / relational natural-language chess helpers.
// Reusable outside UI (zero React imports). Never guesses when ambiguous,
// and never executes an illegal move — strictly grounded in chess.js legal moves.

import { Chess } from "chess.js";
import type { Move, PieceSymbol, Square } from "chess.js";

const PIECE_WORDS: Record<string, PieceSymbol> = {
  pawn: "p",
  pawns: "p",
  knight: "n",
  knights: "n",
  horse: "n",
  horses: "n",
  horsey: "n",
  bishop: "b",
  bishops: "b",
  rook: "r",
  rooks: "r",
  queen: "q",
  queens: "q",
  king: "k",
  kings: "k",
};

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

function sqToCoords(sq: string): [number, number] {
  return [sq.charCodeAt(0) - 97, Number(sq[1]) - 1];
}

function isAdjacent(a: string, b: string): boolean {
  const [af, ar] = sqToCoords(a);
  const [bf, br] = sqToCoords(b);
  return Math.max(Math.abs(af - bf), Math.abs(ar - br)) === 1;
}

function isInFrontOf(candidateSq: string, anchorSq: string, color: "w" | "b"): boolean {
  const [cf, cr] = sqToCoords(candidateSq);
  const [af, ar] = sqToCoords(anchorSq);
  const forward = color === "w" ? 1 : -1;
  return cf === af && cr === ar + forward;
}

function findPieceSquares(game: Chess, color: "w" | "b", piece: PieceSymbol): Square[] {
  const out: Square[] = [];
  for (const row of game.board()) {
    for (const cell of row) {
      if (cell && cell.color === color && cell.type === piece) {
        out.push(cell.square);
      }
    }
  }
  return out;
}

export interface RelationalMoveResolution {
  kind: "single" | "ambiguous" | "none";
  moves: Move[];
  description: string;
}

/**
 * Resolves natural spatial move instructions like:
 *   - "move the knight next to my king"
 *   - "move the pawn in front of my king"
 *   - "push my pawn in front of the queen"
 *   - "move the knight on the kingside"
 *   - "move the rook on the a file"
 */
export function resolveRelationalMove(
  rawTranscript: string,
  game: Chess
): RelationalMoveResolution | null {
  const text = rawTranscript
    .toLowerCase()
    .replace(/[.,?!;:'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const turn = game.turn();
  const legal = game.moves({ verbose: true });

  // Pattern 1: "<piece> (next to|beside|near|in front of|by) (my|our|the) <anchor> (to <sq>)?"
  const relMatch = text.match(
    /\b(?:move|play|push|advance|bring|send)?\s*(?:my|our|the)?\s*(pawn|knight|horse|bishop|rook|queen|king)\s+(next to|beside|near|by|in front of|behind)\s+(?:my|our|the)\s*(king|queen|rook|bishop|knight|horse)(?:\s+(?:to|into|onto|on|at)\s+([a-h][1-8]))?\b/
  );

  if (relMatch) {
    const pieceType = PIECE_WORDS[relMatch[1]];
    const relation = relMatch[2];
    const anchorType = PIECE_WORDS[relMatch[3]];
    const destSq = relMatch[4];

    const anchorSquares = findPieceSquares(game, turn, anchorType);
    if (!anchorSquares.length) {
      return {
        kind: "none",
        moves: [],
        description: `I couldn't find your ${PIECE_NAMES[anchorType]} on the board.`,
      };
    }

    // Match either pieces currently standing near the anchor, OR destination squares adjacent to it
    const sourceCandidates = legal.filter((m) => {
      if (m.piece !== pieceType) return false;
      if (destSq && m.to !== destSq) return false;
      if (relation === "in front of") {
        return anchorSquares.some((a) => isInFrontOf(m.from, a, turn));
      }
      if (relation === "behind") {
        return anchorSquares.some((a) => isInFrontOf(m.from, a, turn === "w" ? "b" : "w"));
      }
      // "next to" / "beside" / "near" / "by": allow moving a piece next to anchor OR landing next to anchor
      return anchorSquares.some((a) => isAdjacent(m.from, a));
    });

    // If none started adjacent, check legal moves that END adjacent to the anchor (e.g. "move my knight next to my king")
    const matches =
      sourceCandidates.length > 0
        ? sourceCandidates
        : legal.filter((m) => {
            if (m.piece !== pieceType) return false;
            if (destSq && m.to !== destSq) return false;
            if (relation === "in front of") {
              return anchorSquares.some((a) => isInFrontOf(m.to, a, turn));
            }
            return anchorSquares.some((a) => isAdjacent(m.to, a));
          });

    if (matches.length === 1) {
      return {
        kind: "single",
        moves: matches,
        description: `Matched ${PIECE_NAMES[matches[0].piece]} ${matches[0].from} to ${matches[0].to} (${matches[0].san}).`,
      };
    }
    if (matches.length > 1) {
      return {
        kind: "ambiguous",
        moves: matches.slice(0, 6),
        description: `${matches.length} legal ${PIECE_NAMES[pieceType]} moves match "${relation} your ${PIECE_NAMES[anchorType]}". Please confirm which one.`,
      };
    }
    return {
      kind: "none",
      moves: [],
      description: `No legal ${PIECE_NAMES[pieceType]} move matches "${relation} your ${PIECE_NAMES[anchorType]}".`,
    };
  }

  // Pattern 2: "<piece> on the (kingside|queenside|<file> file)"
  const sideMatch = text.match(
    /\b(?:move|play|push|advance|develop)?\s*(?:my|our|the)?\s*(pawn|knight|horse|bishop|rook|queen)\s+(?:on|from)\s+(?:the\s+)?(kingside|queenside|([a-h])\s+file)(?:\s+(?:to|into)\s+([a-h][1-8]))?\b/
  );
  if (sideMatch) {
    const pieceType = PIECE_WORDS[sideMatch[1]];
    const side = sideMatch[2];
    const specificFile = sideMatch[3];
    const destSq = sideMatch[4];

    const matches = legal.filter((m) => {
      if (m.piece !== pieceType) return false;
      if (destSq && m.to !== destSq) return false;
      const file = m.from[0];
      if (specificFile) return file === specificFile;
      if (side === "kingside") return ["e", "f", "g", "h"].includes(file);
      return ["a", "b", "c", "d"].includes(file);
    });

    if (matches.length === 1) {
      return {
        kind: "single",
        moves: matches,
        description: `Matched ${matches[0].san} (${matches[0].from} to ${matches[0].to}).`,
      };
    }
    if (matches.length > 1) {
      return {
        kind: "ambiguous",
        moves: matches.slice(0, 6),
        description: `${matches.length} legal moves match your ${PIECE_NAMES[pieceType]} on that side. Please choose one.`,
      };
    }
    return {
      kind: "none",
      moves: [],
      description: `No legal ${PIECE_NAMES[pieceType]} move found on the ${side}.`,
    };
  }

  return null;
}

/**
 * Detects natural conversational move cancellation phrases without triggering on normal prose.
 */
export function isNaturalCancelMove(rawTranscript: string): boolean {
  const text = rawTranscript
    .toLowerCase()
    .replace(/[.,?!;:'"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /^(?:(?:actually|wait|no|oops|sorry|never mind)\s+)*(?:cancel|undo|forget|never mind|scratch|abort)(?:\s+(?:that|my|the|last|this))?(?:\s+move)?(?:\s+please)?$/.test(
    text
  );
}

/**
 * Explains deterministically WHY a candidate move is illegal in the current chess.js position.
 */
export function explainIllegalMove(
  fen: string,
  attemptedMove?: { from?: string; to?: string; piece?: PieceSymbol }
): string {
  const game = new Chess(fen);
  const turnSide = game.turn() === "w" ? "White" : "Black";
  const inCheck = game.isCheck();

  if (game.isGameOver()) {
    return game.isCheckmate()
      ? "No moves are legal because the game has ended in checkmate."
      : "No moves are legal because the game has ended in a draw.";
  }

  if (attemptedMove?.to) {
    const dest = attemptedMove.to as Square;
    const occupant = game.get(dest);
    if (occupant && occupant.color === game.turn()) {
      return `That move is illegal because your own ${PIECE_NAMES[occupant.type]} is already occupying ${dest}.`;
    }
  }

  if (attemptedMove?.from) {
    const src = attemptedMove.from as Square;
    const srcPiece = game.get(src);
    if (!srcPiece) {
      return `There is no piece on ${src} to move.`;
    }
    if (srcPiece.color !== game.turn()) {
      return `That move is illegal because it is ${turnSide}'s turn — you cannot move the opponent's ${PIECE_NAMES[srcPiece.type]}.`;
    }
    const pieceMoves = game.moves({ square: src, verbose: true });
    if (pieceMoves.length === 0) {
      if (inCheck) {
        return `Your ${PIECE_NAMES[srcPiece.type]} on ${src} cannot move because ${turnSide}'s king is in check and this piece cannot block or capture the attacker.`;
      }
      return `Your ${PIECE_NAMES[srcPiece.type]} on ${src} has no legal moves — it may be blocked by other pieces or pinned to protect your king.`;
    }
  }

  if (inCheck) {
    return `${turnSide}'s king is currently in check. Any move must capture the checking piece, block the check, or move the king to a safe square.`;
  }

  if (attemptedMove?.piece) {
    const pName = PIECE_NAMES[attemptedMove.piece];
    return `That ${pName} move is illegal in the current position — it may be blocked, outside how a ${pName} moves, or it would leave ${turnSide}'s king exposed to check.`;
  }

  return `That move isn't legal right now for ${turnSide}. A piece may be blocked, pinned to your king, trying to capture your own piece, or moving in an invalid pattern.`;
}
