// Deterministic, chess.js-grounded tactical motif detector.
// Detects:
//   - Hanging pieces (confirmed: attacked & undefended right now)
//   - Pins (confirmed: sliding piece pins a lower-value piece against a higher-value piece/king)
//   - Skewers (confirmed: sliding piece attacks a high-value piece with another piece behind it)
//   - Forks (opportunity: candidate legal move attacks >= 2 valuable/undefended pieces)
//   - Discovered attacks (opportunity: moving a piece reveals a sliding attack)
// Explicitly distinguishes "confirmed" on-board tactics from "opportunity" candidate moves.

import { Chess } from "chess.js";
import type { PieceSymbol, Square } from "chess.js";

export type DetectedMotifKind =
  | "hanging_piece"
  | "pin"
  | "skewer"
  | "fork"
  | "discovered_attack";

export interface DetectedMotif {
  kind: DetectedMotifKind;
  confidence: "confirmed" | "opportunity";
  side: "w" | "b";
  attackerSquare?: string;
  moveSan?: string;
  targetSquares: string[];
  description: string;
}

const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const PIECE_NAME: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

const COLOR_NAME = (c: "w" | "b") => (c === "w" ? "White" : "Black");

const FILES = "abcdefgh";

function coordsToSquare(file: number, rank: number): Square | null {
  if (file < 0 || file > 7 || rank < 0 || rank > 7) return null;
  return `${FILES[file]}${rank + 1}` as Square;
}

function squareToCoords(square: string): [number, number] {
  return [FILES.indexOf(square[0]), Number(square[1]) - 1];
}

const ROOK_DIRS: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BISHOP_DIRS: Array<[number, number]> = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

function sliderDirs(type: PieceSymbol): Array<[number, number]> {
  if (type === "r") return ROOK_DIRS;
  if (type === "b") return BISHOP_DIRS;
  if (type === "q") return [...ROOK_DIRS, ...BISHOP_DIRS];
  return [];
}

/**
 * Scan rays from every sliding piece (R/B/Q) to detect confirmed pins and skewers.
 */
function detectPinsAndSkewers(game: Chess): DetectedMotif[] {
  const motifs: DetectedMotif[] = [];

  for (const row of game.board()) {
    for (const piece of row) {
      if (!piece) continue;
      const dirs = sliderDirs(piece.type);
      if (!dirs.length) continue;

      const [sf, sr] = squareToCoords(piece.square);
      const enemy: "w" | "b" = piece.color === "w" ? "b" : "w";

      for (const [df, dr] of dirs) {
        let first: { square: Square; type: PieceSymbol; color: "w" | "b" } | null = null;
        let second: { square: Square; type: PieceSymbol; color: "w" | "b" } | null = null;

        for (let step = 1; step < 8; step++) {
          const sq = coordsToSquare(sf + df * step, sr + dr * step);
          if (!sq) break;
          const occupant = game.get(sq);
          if (!occupant) continue;

          if (!first) {
            if (occupant.color !== enemy) break;
            first = { square: sq, type: occupant.type, color: occupant.color };
          } else {
            if (occupant.color === enemy) {
              second = { square: sq, type: occupant.type, color: occupant.color };
            }
            break;
          }
        }

        if (!first || !second) continue;

        const v1 = PIECE_VALUE[first.type];
        const v2 = PIECE_VALUE[second.type];

        if (v2 > v1 && (second.type === "k" || v2 >= 5)) {
          motifs.push({
            kind: "pin",
            confidence: "confirmed",
            side: piece.color,
            attackerSquare: piece.square,
            targetSquares: [first.square, second.square],
            description: `${COLOR_NAME(piece.color)} ${PIECE_NAME[piece.type]} on ${piece.square} pins ${COLOR_NAME(first.color)} ${PIECE_NAME[first.type]} on ${first.square} to the ${PIECE_NAME[second.type]} on ${second.square}.`,
          });
        } else if (v1 > v2 && (first.type === "k" || v1 >= 5) && v2 >= 3) {
          motifs.push({
            kind: "skewer",
            confidence: "confirmed",
            side: piece.color,
            attackerSquare: piece.square,
            targetSquares: [first.square, second.square],
            description: `${COLOR_NAME(piece.color)} ${PIECE_NAME[piece.type]} on ${piece.square} skewers ${COLOR_NAME(first.color)} ${PIECE_NAME[first.type]} on ${first.square} with ${PIECE_NAME[second.type]} behind on ${second.square}.`,
          });
        }
      }
    }
  }

  return motifs.slice(0, 6);
}

/**
 * Detect confirmed hanging pieces (undefended and attacked, or attacked by a
 * strictly lower-value piece).
 */
function detectHangingPieces(game: Chess): DetectedMotif[] {
  const motifs: DetectedMotif[] = [];

  for (const row of game.board()) {
    for (const piece of row) {
      if (!piece || piece.type === "k") continue;
      const enemy: "w" | "b" = piece.color === "w" ? "b" : "w";
      const attackers = game.attackers(piece.square, enemy);
      if (!attackers.length) continue;

      const defended = game.isAttacked(piece.square, piece.color);
      const minAttackerValue = Math.min(
        ...attackers.map((sq) => {
          const p = game.get(sq);
          return p ? PIECE_VALUE[p.type] : 100;
        })
      );

      if (!defended) {
        motifs.push({
          kind: "hanging_piece",
          confidence: "confirmed",
          side: piece.color,
          attackerSquare: attackers[0],
          targetSquares: [piece.square],
          description: `${COLOR_NAME(piece.color)} ${PIECE_NAME[piece.type]} on ${piece.square} is undefended and attacked from ${attackers[0]}.`,
        });
      } else if (minAttackerValue < PIECE_VALUE[piece.type]) {
        motifs.push({
          kind: "hanging_piece",
          confidence: "confirmed",
          side: piece.color,
          attackerSquare: attackers[0],
          targetSquares: [piece.square],
          description: `${COLOR_NAME(piece.color)} ${PIECE_NAME[piece.type]} on ${piece.square} is attacked by a lower-value piece on ${attackers[0]}.`,
        });
      }
    }
  }

  return motifs.slice(0, 6);
}

/**
 * Detect candidate legal-move forks and discovered attacks (opportunities).
 */
function detectOpportunities(game: Chess, fen: string): DetectedMotif[] {
  const motifs: DetectedMotif[] = [];
  const turn = game.turn();
  const opp: "w" | "b" = turn === "w" ? "b" : "w";
  const moves = game.moves({ verbose: true });

  // Pre-collect own pieces currently attacked by opp's sliders? No, check ray changes from `m.from`!
  const ownSliders: Array<{ square: Square; type: PieceSymbol }> = [];
  for (const row of game.board()) {
    for (const p of row) {
      if (p && p.color === turn && sliderDirs(p.type).length > 0) {
        ownSliders.push({ square: p.square, type: p.type });
      }
    }
  }

  let forkCount = 0;
  let discCount = 0;

  for (const m of moves) {
    if (forkCount >= 3 && discCount >= 2) break;
    const after = new Chess(fen);
    try {
      after.move(m);
    } catch {
      continue;
    }

    // 1. Fork opportunity
    if (forkCount < 3 && (m.piece === "n" || m.piece === "p" || m.piece === "q" || m.piece === "b")) {
      const targets: string[] = [];
      const targetSqs: string[] = [];
      for (const row of after.board()) {
        for (const t of row) {
          if (!t || t.color !== opp || t.type === "p") continue;
          const attackers = after.attackers(t.square, turn);
          if (!attackers.includes(m.to as Square)) continue;
          const defended = after.isAttacked(t.square, opp);
          if (t.type === "k" || !defended || PIECE_VALUE[t.type] > PIECE_VALUE[m.piece]) {
            targets.push(`${PIECE_NAME[t.type]} on ${t.square}`);
            targetSqs.push(t.square);
          }
        }
      }
      if (targets.length >= 2) {
        forkCount++;
        motifs.push({
          kind: "fork",
          confidence: "opportunity",
          side: turn,
          attackerSquare: m.to,
          moveSan: m.san,
          targetSquares: targetSqs,
          description: `Opportunity: ${m.san} forks ${targets.slice(0, 3).join(" and ")}.`,
        });
      }
    }

    // 2. Discovered attack opportunity (a friendly slider gains a new target after m.from vacates)
    if (discCount < 2 && m.piece !== "q" && m.piece !== "r" && m.piece !== "b") {
      for (const slider of ownSliders) {
        if (slider.square === m.from) continue;
        const [sf, sr] = squareToCoords(slider.square);
        const [mf, mr] = squareToCoords(m.from);
        const dfRaw = mf - sf;
        const drRaw = mr - sr;
        const isAligned =
          (dfRaw === 0 && drRaw !== 0) ||
          (drRaw === 0 && dfRaw !== 0) ||
          Math.abs(dfRaw) === Math.abs(drRaw);
        if (!isAligned) continue;

        const df = dfRaw === 0 ? 0 : dfRaw / Math.abs(dfRaw);
        const dr = drRaw === 0 ? 0 : drRaw / Math.abs(drRaw);
        const allowedDirs = sliderDirs(slider.type);
        if (!allowedDirs.some(([ad, ar]) => ad === df && ar === dr)) continue;

        // Walk ray after move; check if first piece is an enemy king/queen/rook/undefended minor
        for (let step = 1; step < 8; step++) {
          const sq = coordsToSquare(sf + df * step, sr + dr * step);
          if (!sq) break;
          const occ = after.get(sq);
          if (!occ) continue;
          if (occ.color === opp && (occ.type === "k" || occ.type === "q" || occ.type === "r" || !after.isAttacked(sq, opp))) {
            // Confirm it was previously blocked by m.from
            const beforeOcc = game.get(sq);
            if (beforeOcc && beforeOcc.color === opp && !game.attackers(sq, turn).includes(slider.square)) {
              discCount++;
              motifs.push({
                kind: "discovered_attack",
                confidence: "opportunity",
                side: turn,
                attackerSquare: slider.square,
                moveSan: m.san,
                targetSquares: [sq],
                description: `Opportunity: ${m.san} uncovers a discovered attack by the ${PIECE_NAME[slider.type]} on ${slider.square} against the ${PIECE_NAME[occ.type]} on ${sq}.`,
              });
            }
          }
          break;
        }
        if (discCount >= 2) break;
      }
    }
  }

  return motifs;
}

export function detectAllTactics(fen: string): DetectedMotif[] {
  const game = new Chess(fen);
  return [
    ...detectHangingPieces(game),
    ...detectPinsAndSkewers(game),
    ...detectOpportunities(game, fen),
  ];
}
