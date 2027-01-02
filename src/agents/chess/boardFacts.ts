// Pure deterministic chess board geometry, attack/defender graph & open-file facts.
// Zero React / DOM / network imports — reusable across Vocal Chess and external agents.
// Grounded 100% in chess.js piece geometry (zero LLM guesswork).

import { Chess } from "chess.js";
import type { PieceSymbol, Square } from "chess.js";
import { detectAllTactics } from "../../engine/tactics";
import type { ChessStateSnapshot } from "./types";

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"] as const;

export interface SquareGeometry {
  square: Square;
  occupant: { color: "w" | "b"; type: PieceSymbol } | null;
  attackersByWhite: Square[];
  attackersByBlack: Square[];
  defenders: Square[]; // same color as occupant
  enemyAttackers: Square[]; // opposite color of occupant
  isHanging: boolean;
  legalDestinations: Square[];
}

export interface ExactBoardFacts {
  fen: string;
  turn: "w" | "b";
  inCheck: boolean;
  isCheckmate: boolean;
  isDraw: boolean;
  openFiles: string[];
  halfOpenFiles: { white: string[]; black: string[] };
  legalCastling: string[];
  hangingSquares: SquareGeometry[];
  pinsAndSkewers: string[];
  checksAvailable: string[];
  legalMoveCount: number;
  lastMoveSan: string | null;
}

export function getSquareGeometry(game: Chess, square: Square): SquareGeometry {
  const occ = game.get(square);
  const occupant = occ ? { color: occ.color, type: occ.type } : null;
  const attackersByWhite = game.attackers(square, "w") as Square[];
  const attackersByBlack = game.attackers(square, "b") as Square[];
  const defenders = occupant
    ? occupant.color === "w"
      ? attackersByWhite
      : attackersByBlack
    : [];
  const enemyAttackers = occupant
    ? occupant.color === "w"
      ? attackersByBlack
      : attackersByWhite
    : [];
  const isHanging = Boolean(
    occupant && occupant.type !== "k" && enemyAttackers.length > 0 && defenders.length === 0
  );
  const legalDestinations =
    occupant && occupant.color === game.turn()
      ? (game.moves({ square, verbose: true }).map((m) => m.to) as Square[])
      : [];

  return {
    square,
    occupant,
    attackersByWhite,
    attackersByBlack,
    defenders,
    enemyAttackers,
    isHanging,
    legalDestinations,
  };
}

export function computeOpenFiles(game: Chess): {
  openFiles: string[];
  halfOpenFiles: { white: string[]; black: string[] };
} {
  const openFiles: string[] = [];
  const halfWhite: string[] = [];
  const halfBlack: string[] = [];
  const board = game.board();

  for (let f = 0; f < 8; f++) {
    let whitePawn = false;
    let blackPawn = false;
    for (let r = 0; r < 8; r++) {
      const cell = board[r][f];
      if (cell && cell.type === "p") {
        if (cell.color === "w") whitePawn = true;
        else blackPawn = true;
      }
    }
    const fileName = FILES[f];
    if (!whitePawn && !blackPawn) openFiles.push(fileName);
    else if (!whitePawn) halfWhite.push(fileName);
    else if (!blackPawn) halfBlack.push(fileName);
  }

  return { openFiles, halfOpenFiles: { white: halfWhite, black: halfBlack } };
}

export function computeExactBoardFacts(state: ChessStateSnapshot): ExactBoardFacts {
  const game = new Chess(state.fen);
  const turn = game.turn();
  const { openFiles, halfOpenFiles } = computeOpenFiles(game);
  const moves = game.moves();
  const legalCastling = moves.filter((m) => m.startsWith("O-O"));
  const checksAvailable = moves.filter((m) => m.includes("+") || m.includes("#")).slice(0, 6);

  const hangingSquares: SquareGeometry[] = [];
  for (const row of game.board()) {
    for (const cell of row) {
      if (!cell || cell.type === "k") continue;
      const geo = getSquareGeometry(game, cell.square);
      if (geo.isHanging) hangingSquares.push(geo);
    }
  }

  const tactics = detectAllTactics(state.fen);
  const pinsAndSkewers = tactics
    .filter((t) => t.kind === "pin" || t.kind === "skewer")
    .map((t) => t.description);

  const lastMove = state.history[state.history.length - 1];
  return {
    fen: state.fen,
    turn,
    inCheck: game.isCheck(),
    isCheckmate: game.isCheckmate(),
    isDraw: game.isDraw(),
    openFiles,
    halfOpenFiles,
    legalCastling,
    hangingSquares,
    pinsAndSkewers,
    checksAvailable,
    legalMoveCount: moves.length,
    lastMoveSan: lastMove ? `${lastMove.color === "w" ? "White" : "Black"} ${lastMove.san} (${lastMove.from}-${lastMove.to})` : null,
  };
}

export function isHypotheticalQuery(text: string): boolean {
  return /\b(?:what if|suppose|imagine|hypothetically|if i (?:play|move|grab|take|capture|sacrifice|push|trade)|would .* allow|after (?:playing|moving|capturing|taking))\b/i.test(
    text
  );
}

/**
 * Formats exact, compact, LLM-ready verified facts grounded in chess.js.
 * Automatically prioritizes any squares explicitly mentioned in `userQuery`.
 */
export function buildStructuredFactsForPrompt(
  state: ChessStateSnapshot,
  userQuery = ""
): string[] {
  const facts: string[] = [];
  try {
    const game = new Chess(state.fen);
    const exact = computeExactBoardFacts(state);
    const turnSide = exact.turn === "w" ? "White" : "Black";
    const modeTag = isHypotheticalQuery(userQuery)
      ? "Context: Question includes a HYPOTHETICAL scenario — distinguish hypothetical moves from the CURRENT board below."
      : "Context: CURRENT board state (verified by chess.js).";

    facts.push(modeTag);
    facts.push(`FEN: ${exact.fen}`);
    facts.push(
      `Turn: ${turnSide}; legal moves: ${exact.legalMoveCount}; in check: ${exact.inCheck ? "yes" : "no"}; legal castling: ${exact.legalCastling.length ? exact.legalCastling.join(", ") : "none"}.`
    );
    if (exact.lastMoveSan) facts.push(`Last move: ${exact.lastMoveSan}.`);

    facts.push(
      `Open files (no pawns): ${exact.openFiles.length ? exact.openFiles.join(", ") : "none"}. Half-open for White: ${exact.halfOpenFiles.white.length ? exact.halfOpenFiles.white.join(", ") : "none"}. Half-open for Black: ${exact.halfOpenFiles.black.length ? exact.halfOpenFiles.black.join(", ") : "none"}.`
    );

    if (exact.hangingSquares.length > 0) {
      for (const h of exact.hangingSquares.slice(0, 3)) {
        const occ = h.occupant!;
        facts.push(
          `Hanging (undefended & attacked): ${occ.color === "w" ? "White" : "Black"} ${PIECE_NAMES[occ.type]} on ${h.square} attacked by ${h.enemyAttackers.join(", ")}.`
        );
      }
    } else {
      facts.push("Hanging pieces right now: none.");
    }

    if (exact.pinsAndSkewers.length > 0) {
      facts.push(`Confirmed pins/skewers: ${exact.pinsAndSkewers.slice(0, 2).join(" | ")}.`);
    }
    if (exact.checksAvailable.length > 0) {
      facts.push(`Forcing checks available now: ${exact.checksAvailable.slice(0, 4).join(", ")}.`);
    }

    // Add exact geometry for any square mentioned in userQuery (up to 3)
    const mentioned = Array.from(
      new Set(Array.from(userQuery.toLowerCase().matchAll(/\b([a-h][1-8])\b/g)).map((m) => m[1] as Square))
    ).slice(0, 3);
    for (const sq of mentioned) {
      const geo = getSquareGeometry(game, sq);
      const occText = geo.occupant
        ? `${geo.occupant.color === "w" ? "White" : "Black"} ${PIECE_NAMES[geo.occupant.type]}`
        : "empty";
      const defText = geo.defenders.length ? geo.defenders.join(", ") : "none";
      const attText = geo.enemyAttackers.length ? geo.enemyAttackers.join(", ") : "none";
      const destText = geo.legalDestinations.length ? geo.legalDestinations.slice(0, 6).join(", ") : "none";
      facts.push(
        `Square ${sq}: ${occText}; defenders: ${defText}; enemy attackers: ${attText}; legal moves from ${sq}: ${destText}.`
      );
    }
  } catch {
    facts.push("Board geometry facts unavailable.");
  }
  return facts;
}
