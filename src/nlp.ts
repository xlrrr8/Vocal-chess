
import { Chess, Move, Square } from "chess.js";

export type VoiceAction =
  | "global_command"
  | "move"
  | "ambiguous"
  | "error";

export interface NLPResult {
  rawTranscript: string;
  normalizedCommand: string;
  action: VoiceAction;
  interpretationFeedback: string;
  globalCommand?: "newgame" | "undo" | "history";
  parsedMove?: Move;
  ambiguousMoves?: Move[];
  errorReason?: string;
  parsedStr: string;
}

const PIECES: Record<string, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

const FILES: Record<string, string> = {
  a: "a",
  ay: "a",
  alpha: "a",

  b: "b",
  bee: "b",
  bravo: "b",

  c: "c",
  see: "c",
  sea: "c",
  charlie: "c",

  d: "d",
  dee: "d",
  delta: "d",

  e: "e",
  ee: "e",
  echo: "e",

  f: "f",
  ef: "f",
  foxtrot: "f",

  g: "g",
  gee: "g",
  golf: "g",

  h: "h",
  aitch: "h",
  hotel: "h",
};

const RANKS: Record<string, string> = {
  "1": "1",
  one: "1",
  won: "1",

  "2": "2",
  two: "2",
  too: "2",

  "3": "3",
  three: "3",
  tree: "3",

  "4": "4",
  four: "4",
  for: "4",

  "5": "5",
  five: "5",

  "6": "6",
  six: "6",

  "7": "7",
  seven: "7",

  "8": "8",
  eight: "8",
  ate: "8",
};

const GLOBAL_COMMANDS: Record<
  string,
  "newgame" | "undo" | "history"
> = {
  "new game": "newgame",
  "start new game": "newgame",
  "start a new game": "newgame",
  "restart game": "newgame",
  "restart the game": "newgame",
  "reset game": "newgame",

  "undo": "undo",
  "undo move": "undo",
  "undo last move": "undo",
  "undo my last move": "undo",
  "undo the last move": "undo",
  "take back": "undo",
  "take back last move": "undo",
  "take back the last move": "undo",

  "history": "history",
  "move history": "history",
  "read moves": "history",
  "read my moves": "history",
  "read previous moves": "history",
  "show move history": "history",
  "last moves": "history",
  "what happened": "history",
};

export const normalizeTranscript = (
  input: string
): string => {
  let text = input.toLowerCase().trim();

  // Normalize punctuation without damaging castling notation.
  text = text
    .replace(/[,.!?;:]/g, " ")
    .replace(/[→–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // Correct common chess-specific speech mistakes and synonyms.
  text = text
    .replace(/\b(night|nite|knights|horse|horses)\b/g, "knight")
    .replace(/\b(bishops|vishop)\b/g, "bishop")
    .replace(/\b(rooks|rookie)\b/g, "rook")
    .replace(/\b(queens|quin)\b/g, "queen")
    .replace(/\b(kings)\b/g, "king")
    .replace(/\b(pawns|pon)\b/g, "pawn");

  // Normalize common castling speech variations anywhere in the phrase.
  text = text
    .replace(/\bcastling\b/g, "castle")
    .replace(/\bcastle\s+king(?:'s|s)?\s+(size|said|site|side)\b/g, "castle kingside")
    .replace(/\bcastle\s+queen(?:'s|s)?\s+(size|said|site|side)\b/g, "castle queenside")
    .replace(/\bcastle\s+kingsize\b/g, "castle kingside")
    .replace(/\bcastle\s+queensize\b/g, "castle queenside");

  // Convert spoken coordinates:
  // "echo four" -> "e4"
  // "charlie six" -> "c6"
  // "g one" -> "g1"
  // Note: "to" is intentionally excluded from RANKS so phrases like
  // "e to e5" and "knight from g to f3" are not corrupted into "e2 e5" / "g2 f3".
  const filePattern = Object.keys(FILES)
    .sort((a, b) => b.length - a.length)
    .join("|");

  const rankPattern = Object.keys(RANKS)
    .sort((a, b) => b.length - a.length)
    .join("|");

  const coordinatePattern = new RegExp(
    `\\b(${filePattern})\\s+(${rankPattern})\\b`,
    "g"
  );

  text = text.replace(
    coordinatePattern,
    (_, file, rank) => FILES[file] + RANKS[rank]
  );

  // Recover spoken rank "2" heard as "to" ONLY when it cannot be a preposition
  // before a destination square (e.g. "pawn to e to", "e to to e4", "b to takes c3").
  const toAsTwoPattern = new RegExp(
    `\\b(${filePattern})\\s+to(?=\\s*(?:$|to\\b|takes\\b|take\\b|captures\\b|capture\\b|into\\b|onto\\b|on\\b|at\\b|promote\\b|go\\b|goes\\b))`,
    "g"
  );
  text = text.replace(
    toAsTwoPattern,
    (_, file) => `${FILES[file]}2`
  );

  text = text.replace(/\b([a-h])\s*-\s*([1-8])\b/g, "$1$2");

  // Context-aware chess pronunciation correction.
  const spokenPieceAliases: Record<string, string> = {
    ruk: "rook",
    ruck: "rook",
    ruke: "rook",
    route: "rook",
    root: "rook",
    rooke: "rook",
    rukh: "rook",

    pond: "pawn",
    pon: "pawn",
    pown: "pawn",
    pound: "pawn",

    knite: "knight",
    horsey: "knight",

    bishup: "bishop",
    vishop: "bishop",
    bish: "bishop",

    quin: "queen",
    quinn: "queen",
    kween: "queen",

    kng: "king",
    keeng: "king",
    kin: "king",
        pandu: "pawn",
    panto: "pawn",
    ponto: "pawn",
    pantu: "pawn",
    pan: "pawn",
    naidu: "knight",
    rishabh: "bishop",
  };

  const aliases = Object.keys(spokenPieceAliases).join("|");

  const piecePattern = new RegExp(
    `^((?:(?:please|can you|could you|would you|i want to|move|play|my|the|our)\\s+)*)` +
    `(${aliases})(?=\\s+(?:(?:from|on|at|to|into|takes|take|captures|capture)\\s+)?[a-h][1-8]\\b)`
  );

  text = text.replace(
    piecePattern,
    (_, prefix, word) =>
      prefix + spokenPieceAliases[word]
  );

  // Convert coordinates separated by a hyphen.
  text = text.replace(
    /([a-h][1-8])\s*-\s*([a-h][1-8])/g,
    "$1 $2"
  );

  return text.replace(/\s+/g, " ").trim();
};

const stripPoliteness = (text: string): string => {
  let previous: string;

  do {
    previous = text;

    text = text.replace(
      /^(please|can you|could you|would you|i want to|i would like to|uh|um|erm|well|actually|hey|okay|ok|so|just|like)\s+/,
      ""
    );

  } while (text !== previous);

  return text
    .replace(/\s+(please|thank you|thanks|uh|um|erm)$/, "")
    .trim();
};

const simplifyCommand = (text: string): string => {
  return stripPoliteness(text)
    .replace(/^(move|play|put|place|send)\s+/, "")
    .replace(/\b(my|our|the)\s+/g, "")
    .replace(/\s+/g, " ")
    .trim();
};

const normalizeNotation = (text: string): string => {
  return text
    .toLowerCase()
    .replace(/[+#]+$/, "")
    .trim();
};

const getMoveAliases = (move: Move): Set<string> => {
  const aliases = new Set<string>();

  const piece = PIECES[move.piece];
  const from = move.from;
  const to = move.to;

  // Standard algebraic notation.
  aliases.add(normalizeNotation(move.san));

  // Natural-language destination.
  aliases.add(`${piece} ${to}`);
  aliases.add(`${piece} to ${to}`);
  aliases.add(`${piece} into ${to}`);
  aliases.add(`${piece} onto ${to}`);
  aliases.add(`${piece} go to ${to}`);
  aliases.add(`${piece} goes to ${to}`);

  // Explicit source and destination.
  aliases.add(`${from} ${to}`);
  aliases.add(`${from} to ${to}`);
  aliases.add(`${from}${to}`);
  aliases.add(`from ${from} to ${to}`);

  aliases.add(`${piece} ${from} ${to}`);
  aliases.add(`${piece} ${from} to ${to}`);
  aliases.add(`${piece} from ${from} to ${to}`);
  aliases.add(`${piece} on ${from} to ${to}`);
  aliases.add(`${piece} at ${from} to ${to}`);

  // File-disambiguated moves (e.g., "knight from g to f3", "e to e5").
  aliases.add(`${piece} from ${from[0]} to ${to}`);
  aliases.add(`${piece} ${from[0]} to ${to}`);
  aliases.add(`${piece} ${from[0]} ${to}`);

  // Piece abbreviations.
  aliases.add(`${move.piece} ${to}`);

  // Bare destination / file-to-square for pawn moves.
  if (move.piece === "p") {
    aliases.add(`${from[0]} to ${to}`);
    if (!move.captured) {
      aliases.add(to);
    }
  }

  // Capture commands must match actual captures.
  if (move.captured) {
    const capturedPiece = PIECES[move.captured];

    for (const verb of [
      "take",
      "takes",
      "capture",
      "captures",
    ]) {
      aliases.add(`${piece} ${verb} ${to}`);
      aliases.add(`${piece} ${verb} on ${to}`);
      aliases.add(`${piece} ${verb} ${capturedPiece}`);
      aliases.add(
        `${piece} ${verb} ${capturedPiece} on ${to}`
      );

      aliases.add(`${verb} ${to}`);
      aliases.add(`${verb} on ${to}`);
      aliases.add(`${verb} ${capturedPiece}`);
      aliases.add(`${verb} ${capturedPiece} on ${to}`);

      aliases.add(`${from} ${verb} ${to}`);
      aliases.add(`${piece} ${from} ${verb} ${to}`);
      aliases.add(
        `${piece} from ${from} ${verb} ${to}`
      );
      aliases.add(`${piece} ${from[0]} ${verb} ${to}`);
      aliases.add(`${piece} from ${from[0]} ${verb} ${to}`);

      if (move.piece === "p") {
        aliases.add(`${from[0]} ${verb} ${to}`);
      }
    }

    if (move.flags.includes("e")) {
      aliases.add("en passant");
      aliases.add(`en passant ${to}`);
      aliases.add(`${from[0]} takes ${to} en passant`);
      aliases.add(`${from[0]} captures ${to} en passant`);
      aliases.add(`take ${to} en passant`);
      aliases.add(`capture ${to} en passant`);
    }
  }

  // Castling, including castling with check.
  const san = normalizeNotation(move.san);

  if (san === "o-o") {
    aliases.add("castle");
    aliases.add("castle kingside");
    aliases.add("kingside castle");
    aliases.add("castle king side");
    aliases.add("king side castle");
    aliases.add("short castle");
    aliases.add("castle short");
    aliases.add("0-0");
  }

  if (san === "o-o-o") {
    aliases.add("castle");
    aliases.add("castle queenside");
    aliases.add("queenside castle");
    aliases.add("castle queen side");
    aliases.add("queen side castle");
    aliases.add("long castle");
    aliases.add("castle long");
    aliases.add("0-0-0");
  }

  // Pawn promotion.
  if (move.promotion) {
    const promotion = PIECES[move.promotion];

    aliases.add(`promote to ${promotion}`);
    aliases.add(`promote ${promotion}`);
    aliases.add(`promote pawn to ${promotion}`);

    aliases.add(`${to} promote to ${promotion}`);
    aliases.add(`pawn to ${to} promote to ${promotion}`);
    aliases.add(`${from} to ${to} promote to ${promotion}`);

    aliases.add(`${piece} ${to} promote to ${promotion}`);

    aliases.add(`${from}${to}${move.promotion}`);
    aliases.add(`${to}=${move.promotion}`);
  }

  return aliases;
};

export const parseVoiceToMove = (
  rawTranscript: string,
  game: Chess
): NLPResult => {
  const normalized = normalizeTranscript(rawTranscript);

  const base = {
    rawTranscript,
    normalizedCommand: normalized,
  };

  const error = (reason: string): NLPResult => ({
    ...base,
    action: "error",
    errorReason: reason,
    interpretationFeedback: reason,
    parsedStr: "Failed to parse",
  });

  if (!normalized) {
    return error("No speech command detected.");
  }

  // Match complete global commands.
  // Never use substring matching for destructive actions.
  const globalText = stripPoliteness(normalized);

  const globalCommand = Object.prototype.hasOwnProperty.call(
    GLOBAL_COMMANDS,
    globalText
  )
    ? GLOBAL_COMMANDS[globalText]
    : undefined;

  if (globalCommand) {
    return {
      ...base,
      action: "global_command",
      globalCommand,
      interpretationFeedback:
        `Recognized command: ${globalText}.`,
      parsedStr: `Global: ${globalCommand}`,
    };
  }

  if (game.isGameOver()) {
    return error(
      "The game is over. Say new game to start again."
    );
  }

  const command = normalizeNotation(
    simplifyCommand(normalized)
  );

  // Only consider legal moves from the current position.
  const legalMoves = game.moves({ verbose: true });

  const matches = legalMoves.filter(move =>
    getMoveAliases(move).has(command)
  );

  // Execute only an unambiguous legal interpretation.
  if (matches.length === 1) {
    const move = matches[0];

    const promotion = move.promotion
      ? ` and promote to ${PIECES[move.promotion]}`
      : "";

    return {
      ...base,
      action: "move",
      parsedMove: move,
      interpretationFeedback:
        `${PIECES[move.piece]} from ${move.from} ` +
        `to ${move.to}${promotion} (${move.san}).`,
      parsedStr: `${move.from} \u2192 ${move.to}`,
    };
  }

  // Never guess when multiple legal moves match.
  if (matches.length > 1) {
    const options = matches.map(move => {
      const promotion = move.promotion
        ? `, promote to ${PIECES[move.promotion]}`
        : "";

      return `${PIECES[move.piece]} from ${
        move.from
      } to ${move.to}${promotion}`;
    });

    return {
      ...base,
      action: "ambiguous",
      ambiguousMoves: matches,
      interpretationFeedback:
        `Multiple legal moves are possible. ` +
        `Did you mean ${options.join(" or ")}?`,
      parsedStr: `Ambiguous (${matches.length} options)`,
    };
  }
  
  if (
    /^(castle\b.*|short castle|long castle|king side castle|queen side castle|o-o|o-o-o|0-0|0-0-0)$/.test(command)
  ) {
    const rights = game.fen().split(" ")[2];
    const white = game.turn() === "w";

    const kingSide =
      /kingside|king side|short|^(o-o|0-0)$/.test(command);

    const queenSide =
      /queenside|queen side|long|^(o-o-o|0-0-0)$/.test(command);

    const canCastleKingSide = rights.includes(white ? "K" : "k");
    const canCastleQueenSide = rights.includes(white ? "Q" : "q");

    if (game.isCheck()) {
      return error("Cannot castle while in check.");
    }

    if (kingSide && !canCastleKingSide) {
      return error("Cannot castle: kingside castling rights are lost.");
    }

    if (queenSide && !canCastleQueenSide) {
      return error("Cannot castle: queenside castling rights are lost.");
    }

    if (!canCastleKingSide && !canCastleQueenSide) {
      return error("Cannot castle: castling rights are lost.");
    }

    return error(
      "Cannot castle: the required squares are blocked or under attack."
    );
  }


  // Give useful feedback without executing a guessed move.
  const squares: string[] =
  command.match(/\b[a-h][1-8]\b/g) || [];

  const compact =
    command.match(/^([a-h][1-8])([a-h][1-8])(?:[qrbn])?$/);

  if (compact) {
    squares.push(compact[1], compact[2]);
  }

  const piece = command.match(
    /\b(pawn|knight|bishop|rook|queen|king)\b/
  );

  if (squares.length === 2) {
    const from = squares[0] as Square;
    const to = squares[1] as Square;

    const selected = game.get(from);

    if (!selected) {
      return error(`There is no piece on ${from}.`);
    }

    if (selected.color !== game.turn()) {
      return error(
        `The piece on ${from} belongs to the other side.`
      );
    }

    if (piece && PIECES[selected.type] !== piece[0]) {
      return error(
        `The piece on ${from} is a ${
          PIECES[selected.type]
        }, not a ${piece[0]}.`
      );
    }

    return error(
      `The move from ${from} to ${to} is illegal ` +
      `or does not match the requested command.`
    );
  }

  if (squares.length === 1 && piece) {
    const target = game.get(squares[0] as Square);

    if (target && target.color === game.turn()) {
      return error(
        `${squares[0]} is occupied by your own piece.`
      );
    }

    return error(
      `No legal ${piece[0]} move matching this ` +
      `command was found at ${squares[0]}.`
    );
  }

  if (game.isCheck() && squares.length > 0) {
    return error(
      "Your king is in check. Please give a legal move."
    );
  }

  return error(
    'Command not recognized. Try "knight to f3" ' +
    'or "g1 to f3".'
  );
};
