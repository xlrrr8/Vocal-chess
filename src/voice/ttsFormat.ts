// Pure, unit-testable Natural English Chess Narration Formatter.
// Converts SAN notation, raw moves, coordinates, and technical text into
// clear, conversational spoken English — strictly grounded in chess.js state.

import type { Move } from "chess.js";
import type { NarrationVerbosity } from "../platform/preferences/preferencesStore";

const PIECE_WORDS: Record<string, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

const FILE_WORDS: Record<string, string> = {
  a: "A",
  b: "B",
  c: "C",
  d: "D",
  e: "E",
  f: "F",
  g: "G",
  h: "H",
};

const RANK_WORDS: Record<string, string> = {
  "1": "one",
  "2": "two",
  "3": "three",
  "4": "four",
  "5": "five",
  "6": "six",
  "7": "seven",
  "8": "eight",
};

/**
 * Converts a board coordinate like "f3" -> "F three", "e5" -> "E five".
 */
export function speakSquare(coord: string): string {
  const m = String(coord || "").trim().toLowerCase().match(/^([a-h])([1-8])$/);
  if (!m) return coord;
  return `${FILE_WORDS[m[1]]} ${RANK_WORDS[m[2]]}`;
}

/**
 * Cleans arbitrary UI/coach text before speaking:
 *   - Removes JSON blobs, markdown fences, URLs, internal status tags, & noisy symbols.
 *   - Expands inline SAN moves like "Nf3" or "Qxe5+" into natural spoken phrasing.
 */
export function sanitizeForSpeech(raw: string): string {
  if (!raw) return "";
  let text = String(raw);

  // Drop fenced code blocks or raw JSON objects entirely so technical dumps are never read aloud.
  text = text.replace(/```[\s\S]*?```/g, " ");
  if (/^\s*\{[\s\S]*\}\s*$/.test(text)) {
    return "";
  }
  text = text.replace(/\[AI-phrased[^\]]*\]/gi, "");
  text = text.replace(/\bHTTP\s*\d{3}\b/gi, "");
  text = text.replace(/\b(?:CONFIG_ERROR|INTERNAL_ERROR|PGRST\d+)\b/gi, "");
  text = text.replace(/https?:\/\/\S+/gi, "");
  text = text.replace(/[*_`~]+/g, "");
  text = text.replace(/→/g, " to ");
  text = text.replace(/·/g, ", ");

  // Convert standalone SAN tokens (e.g. Nf3, Qxe5+, O-O, e8=Q) inside coaching prose.
  text = text.replace(/\bO-O-O([+#])?(?![a-zA-Z0-9])/g, (_, suffix) =>
    suffix === "#" ? "castles queenside, checkmate" : suffix === "+" ? "castles queenside, check" : "castles queenside"
  );
  text = text.replace(/\bO-O([+#])?(?![a-zA-Z0-9])/g, (_, suffix) =>
    suffix === "#" ? "castles kingside, checkmate" : suffix === "+" ? "castles kingside, check" : "castles kingside"
  );
  text = text.replace(/\b([KQRBN])([a-h]?[1-8]?)(x)?([a-h][1-8])([+#])?(?![a-zA-Z0-9])/g, (_, p, _dis, cap, sq, suffix) => {
    const pieceWord = PIECE_WORDS[p.toLowerCase()] || "piece";
    const action = cap ? "captures on" : "to";
    const tail = suffix === "#" ? ", checkmate" : suffix === "+" ? ", check" : "";
    return `${pieceWord} ${action} ${speakSquare(sq)}${tail}`;
  });
  // Pawn captures, promotions, and checked pawn moves. Bare coordinates stay
  // coordinates so position descriptions do not introduce a fictional move.
  text = text.replace(/\b([a-h])x([a-h][1-8])(?:=([QRBN]))?([+#])?(?![a-zA-Z0-9])/g, (_, _file, sq, promoted, suffix) =>
    `pawn captures on ${speakSquare(sq)}${promoted ? ", promotes to a " + PIECE_WORDS[promoted.toLowerCase()] : ""}${suffix === "#" ? ", checkmate" : suffix === "+" ? ", check" : ""}`
  );
  text = text.replace(/\b([a-h][1-8])=([QRBN])([+#])?(?![a-zA-Z0-9])/g, (_, sq, promoted, suffix) =>
    `pawn moves to ${speakSquare(sq)}, promotes to a ${PIECE_WORDS[promoted.toLowerCase()]}${suffix === "#" ? ", checkmate" : suffix === "+" ? ", check" : ""}`
  );
  text = text.replace(/\b([a-h][1-8])([+#])(?![a-zA-Z0-9])/g, (_, sq, suffix) => `${speakSquare(sq)}, ${suffix === "#" ? "checkmate" : "check"}`);
  text = text.replace(/#+/g, "");
  // Convert bare squares like e4 / f3 when standalone.
  text = text.replace(/\b([a-h][1-8])\b/g, (sq) => speakSquare(sq));

  // Normalize punctuation & spacing for natural pauses.
  text = text.replace(/\s+/g, " ").replace(/\s+([,.;!?])/g, "$1").trim();
  return text;
}

export interface MoveNarrationOptions {
  actor: "you" | "computer" | "white" | "black";
  verbosity: NarrationVerbosity;
  inCheck?: boolean;
  isCheckmate?: boolean;
  isStalemate?: boolean;
  isDraw?: boolean;
}

/**
 * Formats a verified chess.js Move object into natural spoken English.
 * Example:
 *   Nf3 (you, conversational) -> "You've moved your knight to F three."
 *   Qxe5+ (computer, conversational) -> "The computer's queen captures your pawn on E five. Your king is in check."
 */
export function formatMoveForSpeech(move: Move, opts: MoveNarrationOptions): string {
  const piece = PIECE_WORDS[move.piece] || "piece";
  const fromSq = speakSquare(move.from);
  const toSq = speakSquare(move.to);
  const captured = move.captured ? PIECE_WORDS[move.captured] || "piece" : null;
  const promoted = move.promotion ? PIECE_WORDS[move.promotion] || "piece" : null;
  const isEnPassant = move.flags?.includes("e");
  const isKingside = move.san.startsWith("O-O") && !move.san.startsWith("O-O-O");
  const isQueenside = move.san.startsWith("O-O-O");

  const lead =
    opts.actor === "you"
      ? opts.verbosity === "brief"
        ? ""
        : "You've moved your "
      : opts.actor === "computer"
        ? opts.verbosity === "brief"
          ? "Computer: "
          : "The computer moves its "
        : opts.actor === "white"
          ? "White's "
          : "Black's ";

  let sentence = "";

  if (isKingside || isQueenside) {
    const side = isKingside ? "kingside" : "queenside";
    sentence =
      opts.actor === "you"
        ? opts.verbosity === "brief" ? `Castles ${side}.` : `You've castled ${side}.`
        : opts.actor === "computer"
          ? `The computer castles ${side}.`
          : `${opts.actor === "white" ? "White" : "Black"} castles ${side}.`;
  } else if (captured) {
    if (opts.verbosity === "brief") {
      sentence = `${lead ? lead.replace(/moved your |moves its /, "") : ""}${piece} captures on ${toSq}.`;
    } else if (opts.actor === "you") {
      sentence = `Your ${piece} captures the ${captured} on ${toSq}${isEnPassant ? ", en passant" : ""}.`;
    } else if (opts.actor === "computer") {
      sentence = `The computer's ${piece} captures your ${captured} on ${toSq}${isEnPassant ? ", en passant" : ""}.`;
    } else {
      sentence = `${opts.actor === "white" ? "White" : "Black"}'s ${piece} captures the ${captured} on ${toSq}${isEnPassant ? ", en passant" : ""}.`;
    }
    if (opts.verbosity === "detailed") {
      sentence = sentence.replace(/\.$/, `, moving from ${fromSq}.`);
    }
  } else if (opts.verbosity === "brief") {
    const capPiece = piece.charAt(0).toUpperCase() + piece.slice(1);
    sentence = `${lead ? lead.replace(/You've moved your /, "").replace(/The computer moves its /, "Computer ") : ""}${capPiece} to ${toSq}.`;
  } else if (opts.verbosity === "detailed") {
    sentence = `${lead}${piece} from ${fromSq} to ${toSq}.`;
  } else {
    sentence = `${lead}${piece} to ${toSq}.`;
  }

  if (promoted) {
    sentence = sentence.replace(/\.$/, "") + `, and promotes to a ${promoted}.`;
  }

  if (opts.isCheckmate) {
    sentence += opts.actor === "you" ? " Checkmate! Well played, you win." : " Checkmate. The game is over.";
  } else if (opts.isStalemate) {
    sentence += " Stalemate. The game ends in a draw.";
  } else if (opts.isDraw) {
    sentence += " The game is a draw.";
  } else if (opts.inCheck) {
    sentence += opts.actor === "computer" ? " Your king is in check." : " Check.";
  }

  return sentence.replace(/\s+/g, " ").trim();
}
