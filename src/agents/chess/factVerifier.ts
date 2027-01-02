// Deterministic chess fact verifier.
// Validates BOTH:
//   1. SAN move tokens against legal/history/tool-fact sets
//   2. Board-specific geometry claims against live chess.js state:
//      - Square occupants ("White knight on c4", "pawn on e5")
//      - Explicit defender/protector claims ("bishop on f1 defends e4")
//      - Undefended/hanging claims ("pawn on e4 is undefended / hanging")
//      - Open-file claims ("the e-file is open", "open d-file")
// Safely exempts explicitly hypothetical clauses ("if you", "would", "could").

import { Chess } from "chess.js";
import type { PieceSymbol, Square } from "chess.js";
import type { AgentResponse, FactCheckResult, FactVerifier } from "../core/types";
import { computeOpenFiles, getSquareGeometry } from "./boardFacts";
import type { ChessStateSnapshot } from "./types";

const SAN_TOKEN_RE = /\b(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?[+#]?)\b/g;

const PIECE_MAP: Record<string, PieceSymbol> = {
  pawn: "p",
  knight: "n",
  bishop: "b",
  rook: "r",
  queen: "q",
  king: "k",
};

const PIECE_NAME: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

function isHypotheticalSentence(sentence: string): boolean {
  return /\b(?:if you|if black|if white|suppose|imagine|hypothetically|would|might|could become|after playing|after capturing|once you|when you|in that case)\b/i.test(
    sentence
  );
}

export class ChessFactVerifier implements FactVerifier<ChessStateSnapshot> {
  verify(
    response: AgentResponse,
    state: ChessStateSnapshot,
    options: { allowHypothetical?: boolean } = {}
  ): FactCheckResult {
    if (!response.ok || response.cancelled || response.stale) {
      return { valid: true, issues: [] };
    }

    const text = response.text || "";
    const issues: string[] = [];

    // 1. Validate SAN move tokens against grounded facts + legal moves + history.
    // For explicitly hypothetical questions ("If you played Qh5..."), also permit legal
    // moves for the flipped side so real hypotheticals aren't falsely flagged on opponent's turn.
    const claimedTokens = text.match(SAN_TOKEN_RE);
    if (claimedTokens && claimedTokens.length > 0) {
      const allowed = new Set<string>();
      const stripDecor = (s: string) => s.replace(/[+#!?]+$/g, "");

      for (const fact of response.groundedFacts) {
        const factTokens = fact.match(SAN_TOKEN_RE) || [];
        for (const tok of factTokens) allowed.add(stripDecor(tok));
      }

      try {
        const gameForSan = new Chess(state.fen);
        for (const m of gameForSan.moves()) allowed.add(stripDecor(m));
        if (options.allowHypothetical) {
          const parts = state.fen.split(" ");
          if (parts.length >= 2) {
            parts[1] = parts[1] === "w" ? "b" : "w";
            parts[3] = "-";
            try {
              const flipped = new Chess(parts.join(" "));
              for (const m of flipped.moves()) allowed.add(stripDecor(m));
            } catch {
              // Ignore illegal flipped FEN (e.g. king left in check).
            }
          }
        }
      } catch {
        // Ignore invalid FEN.
      }

      for (const h of state.history) {
        allowed.add(stripDecor(h.san));
      }

      for (const token of claimedTokens) {
        const clean = stripDecor(token);
        if (!allowed.has(clean)) {
          issues.push(`Ungrounded move token "${token}" not found in tool facts, history, or legal moves.`);
        }
      }
    }

    // 2. Validate board-specific geometry claims sentence by sentence.
    let game: Chess | null = null;
    try {
      game = new Chess(state.fen);
    } catch {
      return { valid: issues.length === 0, issues };
    }

    const { openFiles } = computeOpenFiles(game);
    const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);

    for (const sentence of sentences) {
      // Do not falsely reject explicitly hypothetical future-state reasoning.
      if (options.allowHypothetical !== false && isHypotheticalSentence(sentence)) {
        continue;
      }

      // 2a. Square occupant claims: "(white|black)? (pawn|knight|bishop|rook|queen|king) on <sq>"
      for (const m of sentence.matchAll(
        /\b(?:(white|black)\s+)?(pawn|knight|bishop|rook|queen|king)\s+(?:is\s+)?on\s+([a-h][1-8])\b/gi
      )) {
        const claimedColor = m[1] ? (m[1].toLowerCase() === "white" ? "w" : "b") : null;
        const claimedType = PIECE_MAP[m[2].toLowerCase()];
        const sq = m[3].toLowerCase() as Square;
        const actual = game.get(sq);
        if (!actual) {
          issues.push(`Claimed ${m[2]} on ${sq}, but ${sq} is empty.`);
        } else if (actual.type !== claimedType || (claimedColor && actual.color !== claimedColor)) {
          issues.push(
            `Claimed ${claimedColor ? (claimedColor === "w" ? "White" : "Black") + " " : ""}${m[2]} on ${sq}, but ${sq} holds ${actual.color === "w" ? "White" : "Black"} ${PIECE_NAME[actual.type]}.`
          );
        }
      }

      // 2b. Explicit piece-defends-square claims: "(pawn|knight|...) on <src> defends|protects|guards <dst>"
      for (const m of sentence.matchAll(
        /\b(?:(white|black)\s+)?(pawn|knight|bishop|rook|queen|king)\s+on\s+([a-h][1-8])\s+(?:currently\s+)?(defends|protects|guards|supports|backs up)\s+(?:the\s+)?(?:(?:white|black|your|their|opponent's)\s+)?(?:(?:pawn|knight|bishop|rook|queen|king)\s+(?:on\s+)?)?([a-h][1-8])\b/gi
      )) {
        const src = m[3].toLowerCase() as Square;
        const dst = m[5].toLowerCase() as Square;
        const srcPiece = game.get(src);
        if (!srcPiece) {
          issues.push(`Claimed piece on ${src} ${m[4]} ${dst}, but ${src} is empty.`);
          continue;
        }
        const sameColorAttackers = game.attackers(dst, srcPiece.color) as Square[];
        if (!sameColorAttackers.includes(src)) {
          issues.push(`Claimed ${PIECE_NAME[srcPiece.type]} on ${src} ${m[4]} ${dst}, which is false by chess.js geometry.`);
        }
      }

      // 2c. Explicit piece-attacks-square claims: "(pawn|knight|...) on <src> attacks|targets|threatens <dst>"
      for (const m of sentence.matchAll(
        /\b(?:(white|black)\s+)?(pawn|knight|bishop|rook|queen|king)\s+on\s+([a-h][1-8])\s+(?:currently\s+)?(attacks|targets|threatens|hits)\s+(?:the\s+)?(?:(?:white|black|your|their|opponent's)\s+)?(?:(?:pawn|knight|bishop|rook|queen|king)\s+(?:on\s+)?)?([a-h][1-8])\b/gi
      )) {
        const src = m[3].toLowerCase() as Square;
        const dst = m[5].toLowerCase() as Square;
        const srcPiece = game.get(src);
        if (!srcPiece) {
          issues.push(`Claimed piece on ${src} ${m[4]} ${dst}, but ${src} is empty.`);
          continue;
        }
        const att = game.attackers(dst, srcPiece.color) as Square[];
        if (!att.includes(src)) {
          issues.push(`Claimed ${PIECE_NAME[srcPiece.type]} on ${src} ${m[4]} ${dst}, which is false by chess.js geometry.`);
        }
      }

      // 2d. Undefended / hanging claims: "(pawn|...|piece) on <sq> is (currently )?(undefended|unprotected|hanging)"
      for (const m of sentence.matchAll(
        /\b(?:pawn|knight|bishop|rook|queen|piece)\s+on\s+([a-h][1-8])\s+is\s+(?:currently\s+)?(undefended|unprotected|hanging|un-defended)\b/gi
      )) {
        const sq = m[1].toLowerCase() as Square;
        const geo = getSquareGeometry(game, sq);
        if (!geo.occupant) {
          issues.push(`Claimed piece on ${sq} is ${m[2]}, but ${sq} is empty.`);
        } else if (geo.defenders.length > 0) {
          issues.push(
            `Claimed ${PIECE_NAME[geo.occupant.type]} on ${sq} is ${m[2]}, but it is defended by ${geo.defenders.join(", ")}.`
          );
        } else if (m[2].toLowerCase() === "hanging" && geo.enemyAttackers.length === 0) {
          issues.push(`Claimed ${PIECE_NAME[geo.occupant.type]} on ${sq} is hanging, but no enemy piece attacks ${sq}.`);
        }
      }

      // 2e. Open-file claims: "(?:the )?([a-h])-file is (?:completely |wide )?open" OR "open ([a-h])-file"
      for (const m of sentence.matchAll(/\b([a-h])-file\s+is\s+(?:currently\s+|completely\s+|wide\s+)?open\b/gi)) {
        const file = m[1].toLowerCase();
        if (!openFiles.includes(file)) {
          issues.push(`Claimed the ${file}-file is open, but pawns still occupy the ${file}-file.`);
        }
      }
      for (const m of sentence.matchAll(/\b(?<!half[-\s])open\s+([a-h])-file\b/gi)) {
        const file = m[1].toLowerCase();
        if (!openFiles.includes(file)) {
          issues.push(`Claimed an open ${file}-file, but pawns still occupy the ${file}-file.`);
        }
      }
    }

    return {
      valid: issues.length === 0,
      issues,
    };
  }
}
