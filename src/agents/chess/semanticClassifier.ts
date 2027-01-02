// Zero-cost, UI-independent hybrid semantic classifier & grounded compound Q&A engine.
// Distinguishes coaching/conceptual questions from executable move commands,
// decomposes compound questions across clauses, scores weighted chess concepts,
// and grounds answers strictly in live chess.js board state + verified tactical scans.
//
// HONESTY CONTRACT:
// This module performs deterministic rule-based semantic scoring (zero LLM calls).
// It always labels its output `method: "rule-based-semantic"` so callers never
// misrepresent rule-based reasoning as generative model inference.

import { Chess } from "chess.js";
import type { Move, PieceSymbol, Square } from "chess.js";
import { detectAllTactics } from "../../engine/tactics";
import type { LearningProfile } from "../../learning/learningProfile";

export type ChessConcept =
  | "opening_development"
  | "queen_timing"
  | "next_turn_watch"
  | "king_safety_castling"
  | "center_control"
  | "tactics_motifs"
  | "piece_comparison"
  | "position_eval"
  | "better_move_advice"
  | "illegal_or_rules"
  | "mistake_practice"
  | "check_checkmate_draw"
  | "promotion_endgame";

export interface SemanticClassification {
  isQuestion: boolean;
  isBeginnerPersona: boolean;
  isCompound: boolean;
  clauses: string[];
  concepts: Array<{ concept: ChessConcept; score: number; matchedTokens: string[] }>;
  confidence: number;
  needsClarification: boolean;
  method: "rule-based-semantic";
}

export interface GroundedSemanticReply {
  text: string;
  simpleText: string;
  groundedFacts: string[];
  concepts: ChessConcept[];
  isCompound: boolean;
  method: "rule-based-semantic";
  needsClarification: boolean;
}

const STOPWORDS = new Set([
  "a", "an", "the", "to", "of", "in", "on", "for", "at", "by", "from", "with", "into",
  "and", "or", "but", "so", "as", "if", "then", "than", "that", "this", "these", "those",
  "my", "your", "our", "their", "its", "me", "you", "i", "we", "they", "it",
  "am", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had",
  "do", "does", "did", "can", "could", "would", "will", "just", "very", "really",
  "too", "also", "please", "tell", "give", "show", "about", "like", "know", "want",
]);

const STEM_MAP: Record<string, string> = {
  knights: "knight",
  horses: "knight",
  horse: "knight",
  horsey: "knight",
  bishops: "bishop",
  rooks: "rook",
  queens: "queen",
  kings: "king",
  pawns: "pawn",
  pieces: "piece",
  developing: "develop",
  development: "develop",
  developed: "develop",
  develops: "develop",
  opening: "open",
  openings: "open",
  moving: "move",
  moved: "move",
  moves: "move",
  bringing: "bring",
  brings: "bring",
  watching: "watch",
  watched: "watch",
  watches: "watch",
  looking: "look",
  looks: "look",
  threats: "threat",
  threatening: "threat",
  attacking: "attack",
  attacks: "attack",
  attacked: "attack",
  attackers: "attack",
  defending: "defend",
  defended: "defend",
  undefended: "undefend",
  unprotected: "undefend",
  hanging: "hang",
  hangs: "hang",
  castling: "castle",
  castled: "castle",
  castles: "castle",
  protecting: "protect",
  safety: "safe",
  safer: "safe",
  safely: "safe",
  controlling: "control",
  controls: "control",
  central: "center",
  centre: "center",
  mistakes: "mistake",
  blunders: "blunder",
  errors: "mistake",
  weaknesses: "weak",
  weakness: "weak",
  improving: "improve",
  practicing: "practice",
  studying: "study",
  learning: "learn",
  beginner: "beginner",
  newbie: "beginner",
  novice: "beginner",
  forks: "fork",
  pins: "pin",
  pinned: "pin",
  skewers: "skewer",
  discovered: "discover",
  tactics: "tactic",
  tactical: "tactic",
  traps: "trap",
  captures: "capture",
  capturing: "capture",
  taking: "capture",
  promoting: "promot",
  promotion: "promot",
  promote: "promot",
  checkmating: "checkmate",
  checkmated: "checkmate",
  mate: "checkmate",
  mated: "checkmate",
  draws: "draw",
  stalemated: "stalemate",
  rules: "rule",
  turns: "turn",
  opponents: "opponent",
  enemies: "opponent",
  enemy: "opponent",
  replies: "reply",
  responding: "reply",
  response: "reply",
  stronger: "strong",
  better: "better",
  worse: "weak",
  worth: "value",
  difference: "compare",
  differences: "compare",
  versus: "compare",
  vs: "compare",
  positions: "position",
  ideas: "idea",
  plans: "plan",
  principles: "principle",
  tips: "tip",
  advice: "tip",
  losing: "lose",
  winning: "win",
  ahead: "advantage",
  behind: "advantage",
  early: "early",
  before: "before",
  soon: "early",
  later: "after",
  first: "first",
  starting: "start",
};

function expandContractions(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\bi'm\b/g, "i am")
    .replace(/\bi've\b/g, "i have")
    .replace(/\bi'd\b/g, "i would")
    .replace(/\bdon't\b/g, "do not")
    .replace(/\bdoesn't\b/g, "does not")
    .replace(/\bdidn't\b/g, "did not")
    .replace(/\bcan't\b/g, "cannot")
    .replace(/\bwon't\b/g, "will not")
    .replace(/\bshouldn't\b/g, "should not")
    .replace(/\bwhat's\b/g, "what is")
    .replace(/\bthat's\b/g, "that is")
    .replace(/\bit's\b/g, "it is")
    .replace(/\bwho's\b/g, "who is")
    .replace(/\bwhere's\b/g, "where is")
    .replace(/\bopponent's\b/g, "opponent");
}

function stemToken(tok: string): string {
  if (STEM_MAP[tok]) return STEM_MAP[tok];
  if (tok.length > 5 && tok.endsWith("ing")) return tok.slice(0, -3);
  if (tok.length > 4 && tok.endsWith("es")) return tok.slice(0, -2);
  if (tok.length > 3 && tok.endsWith("s") && !tok.endsWith("ss")) return tok.slice(0, -1);
  return tok;
}

export function tokenizeAndStem(raw: string): string[] {
  const expanded = expandContractions(raw).replace(/[^a-z0-9\s]/g, " ");
  return expanded
    .split(/\s+/)
    .map((t) => stemToken(t.trim()))
    .filter((t) => t.length > 0 && !STOPWORDS.has(t));
}

export function splitClauses(raw: string): string[] {
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const rawParts = normalized
    .split(/\s*(?:\?|;|\.\s+(?=[A-Z]|why|what|how|should|can|could|is|are|do|does|also)|\band\b(?=\s+(?:what|why|how|should|can|could|is|are|do|does|also|where|when|watch|check|avoid))|,\s*(?=(?:what|why|how|should|can|could|is|are|do|does|also|where|when|and\s+(?:what|why|how|should|can|could))))\s*/i)
    .map((p) => p.replace(/^and\s+/i, "").trim())
    .filter((p) => p.length >= 3);
  return rawParts.length ? rawParts : [normalized];
}

interface ConceptRule {
  concept: ChessConcept;
  tokens: Record<string, number>;
  boostIfAll?: Array<{ req: string[]; bonus: number }>;
  threshold: number;
}

const CONCEPT_RULES: ConceptRule[] = [
  {
    concept: "queen_timing",
    tokens: {
      queen: 2.2,
      early: 1.8,
      before: 1.8,
      first: 1.2,
      wait: 1.4,
      rush: 1.4,
      bring: 0.9,
      move: 0.6,
      out: 0.9,
      knight: 0.9,
      bishop: 0.9,
      minor: 1.0,
      chase: 1.4,
      tempo: 1.6,
      active: 0.7,
    },
    boostIfAll: [
      { req: ["queen", "before"], bonus: 2.2 },
      { req: ["queen", "early"], bonus: 2.2 },
      { req: ["queen", "knight"], bonus: 1.6 },
      { req: ["queen", "bishop"], bonus: 1.6 },
      { req: ["queen", "wait"], bonus: 1.5 },
    ],
    threshold: 3.1,
  },
  {
    concept: "opening_development",
    tokens: {
      develop: 2.4,
      open: 2.0,
      knight: 1.1,
      bishop: 1.1,
      minor: 1.8,
      bring: 1.2,
      out: 1.0,
      start: 1.3,
      first: 0.9,
      principle: 1.8,
      tip: 1.1,
      back: 0.9,
      rank: 0.9,
      beginner: 0.6,
      before: 0.7,
    },
    boostIfAll: [
      { req: ["bring", "knight"], bonus: 1.8 },
      { req: ["knight", "out"], bonus: 1.5 },
      { req: ["bishop", "out"], bonus: 1.5 },
      { req: ["develop", "piece"], bonus: 1.5 },
      { req: ["open", "principle"], bonus: 1.5 },
    ],
    threshold: 2.3,
  },
  {
    concept: "next_turn_watch",
    tokens: {
      watch: 2.5,
      next: 1.8,
      turn: 1.8,
      careful: 1.9,
      danger: 2.0,
      threat: 2.0,
      opponent: 1.5,
      reply: 1.8,
      prepare: 1.5,
      expect: 1.5,
      avoid: 1.5,
      look: 0.8,
      out: 0.6,
      risk: 1.8,
      hang: 1.6,
      undefend: 1.6,
      check: 0.7,
      capture: 0.8,
      after: 0.7,
    },
    boostIfAll: [
      { req: ["watch", "turn"], bonus: 2.0 },
      { req: ["watch", "next"], bonus: 1.8 },
      { req: ["look", "out"], bonus: 1.6 },
      { req: ["opponent", "threat"], bonus: 1.6 },
      { req: ["what", "watch"], bonus: 1.4 },
    ],
    threshold: 2.3,
  },
  {
    concept: "king_safety_castling",
    tokens: {
      castle: 2.8,
      king: 1.6,
      safe: 2.2,
      protect: 1.8,
      shield: 1.6,
      shelter: 1.6,
      exposed: 1.8,
      tuck: 1.6,
      corner: 1.0,
    },
    boostIfAll: [
      { req: ["king", "safe"], bonus: 1.9 },
      { req: ["protect", "king"], bonus: 1.8 },
    ],
    threshold: 2.4,
  },
  {
    concept: "center_control",
    tokens: {
      center: 2.8,
      middle: 2.0,
      space: 1.7,
      control: 1.7,
      e4: 1.5,
      d4: 1.5,
      e5: 1.5,
      d5: 1.5,
      pawn: 0.8,
      fight: 1.2,
    },
    boostIfAll: [{ req: ["center", "control"], bonus: 1.6 }],
    threshold: 2.4,
  },
  {
    concept: "tactics_motifs",
    tokens: {
      fork: 2.8,
      pin: 2.6,
      skewer: 2.8,
      discover: 2.4,
      tactic: 2.4,
      trap: 2.0,
      combo: 2.0,
      double: 1.6,
      attack: 0.8,
      hang: 1.8,
      undefend: 1.8,
      free: 1.2,
      sacrifice: 2.0,
    },
    boostIfAll: [{ req: ["double", "attack"], bonus: 2.0 }],
    threshold: 2.4,
  },
  {
    concept: "piece_comparison",
    tokens: {
      compare: 2.4,
      value: 2.2,
      point: 1.8,
      strong: 1.5,
      worth: 2.2,
      knight: 0.7,
      bishop: 0.7,
      rook: 0.7,
      queen: 0.7,
      pawn: 0.6,
      exchange: 1.8,
      trade: 1.8,
    },
    boostIfAll: [
      { req: ["knight", "bishop"], bonus: 1.8 },
      { req: ["compare", "piece"], bonus: 1.5 },
      { req: ["piece", "value"], bonus: 1.8 },
    ],
    threshold: 2.6,
  },
  {
    concept: "position_eval",
    tokens: {
      eval: 2.6,
      evaluate: 2.6,
      score: 2.2,
      win: 1.6,
      lose: 1.6,
      advantage: 2.2,
      position: 1.2,
      standing: 1.8,
      doing: 1.3,
    },
    threshold: 2.3,
  },
  {
    concept: "better_move_advice",
    tokens: {
      should: 1.1,
      play: 1.2,
      recommend: 2.2,
      suggest: 2.2,
      best: 2.0,
      better: 1.8,
      idea: 1.5,
      plan: 1.8,
      hint: 2.2,
      clue: 1.9,
      option: 1.6,
      alternative: 1.8,
      candidate: 1.9,
      next: 0.9,
      move: 0.6,
    },
    boostIfAll: [
      { req: ["should", "play"], bonus: 1.5 },
      { req: ["better", "move"], bonus: 1.6 },
      { req: ["best", "move"], bonus: 1.6 },
    ],
    threshold: 2.4,
  },
  {
    concept: "illegal_or_rules",
    tokens: {
      illegal: 2.8,
      legal: 2.0,
      allow: 2.0,
      rule: 2.4,
      cannot: 1.5,
      stuck: 1.8,
      block: 1.4,
      valid: 2.0,
      how: 0.6,
    },
    threshold: 2.4,
  },
  {
    concept: "mistake_practice",
    tokens: {
      mistake: 2.6,
      blunder: 2.6,
      improve: 2.2,
      practice: 2.6,
      study: 2.4,
      learn: 2.0,
      weak: 2.0,
      train: 2.0,
      drill: 2.2,
      puzzle: 2.2,
      progress: 2.0,
    },
    threshold: 2.4,
  },
  {
    concept: "check_checkmate_draw",
    tokens: {
      checkmate: 2.8,
      check: 1.8,
      stalemate: 2.8,
      draw: 2.4,
      escape: 1.8,
      endgame: 2.0,
      win: 1.0,
    },
    threshold: 2.3,
  },
  {
    concept: "promotion_endgame",
    tokens: {
      promot: 2.8,
      upgrade: 2.0,
      passant: 2.8,
      eighth: 2.0,
      end: 0.8,
      pawn: 0.8,
    },
    threshold: 2.3,
  },
];

export function isLikelyConversationalQuestion(raw: string): boolean {
  const expanded = expandContractions(raw).trim();
  if (!expanded) return false;
  if (expanded.includes("?")) return true;
  if (/\b(?:why|what|how|when|where|which|should|could|would|explain|teach|understand|tell me|help me|new to chess|beginner|mistake|blunder|principle|watch for|look out for|before moving|instead of)\b/.test(expanded)) {
    return true;
  }
  const wordCount = expanded.split(/\s+/).length;
  return wordCount >= 7;
}

export function classifySemanticIntent(raw: string): SemanticClassification {
  const expanded = expandContractions(raw).trim();
  const tokens = tokenizeAndStem(raw);
  const tokenSet = new Set(tokens);
  const clauses = splitClauses(raw);

  const isBeginnerPersona = /\b(?:new to chess|beginner|just started|learning chess|novice|first time)\b/.test(
    expanded
  );
  const isQuestion = isLikelyConversationalQuestion(raw);

  const scored: Array<{ concept: ChessConcept; score: number; matchedTokens: string[] }> = [];
  for (const rule of CONCEPT_RULES) {
    let score = 0;
    const matched: string[] = [];
    for (const [tok, weight] of Object.entries(rule.tokens)) {
      if (tokenSet.has(tok)) {
        score += weight;
        matched.push(tok);
      }
    }
    if (rule.boostIfAll) {
      for (const boost of rule.boostIfAll) {
        if (boost.req.every((r) => tokenSet.has(r) || expanded.includes(r))) {
          score += boost.bonus;
        }
      }
    }
    if (score >= rule.threshold) {
      scored.push({ concept: rule.concept, score: Number(score.toFixed(2)), matchedTokens: matched });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0]?.score ?? 0;
  const confidence = scored.length ? Math.min(1, Number((topScore / 5.5).toFixed(2))) : 0;

  return {
    isQuestion,
    isBeginnerPersona,
    isCompound: clauses.length > 1 || scored.length >= 2,
    clauses,
    concepts: scored,
    confidence,
    needsClarification: scored.length === 0 || confidence < 0.35,
    method: "rule-based-semantic",
  };
}

function getDevelopedInfo(game: Chess, color: "w" | "b"): {
  undevelopedMinors: string[];
  queenMoved: boolean;
  canCastle: string[];
  centerPawns: string[];
} {
  const backRank = color === "w" ? "1" : "8";
  const minorHome: Array<{ sq: Square; piece: PieceSymbol; label: string }> = [
    { sq: (`b${backRank}` as Square), piece: "n", label: `knight on b${backRank}` },
    { sq: (`g${backRank}` as Square), piece: "n", label: `knight on g${backRank}` },
    { sq: (`c${backRank}` as Square), piece: "b", label: `bishop on c${backRank}` },
    { sq: (`f${backRank}` as Square), piece: "b", label: `bishop on f${backRank}` },
  ];
  const undevelopedMinors = minorHome
    .filter((m) => {
      const p = game.get(m.sq);
      return p && p.color === color && p.type === m.piece;
    })
    .map((m) => m.label);

  const qHome = (`d${backRank}` as Square);
  const qCell = game.get(qHome);
  const queenMoved = !(qCell && qCell.color === color && qCell.type === "q");

  const canCastle = game.moves().filter((m) => m.startsWith("O-O"));
  const centerSqs: Square[] = ["e4", "d4", "e5", "d5"];
  const centerPawns = centerSqs.filter((sq) => {
    const p = game.get(sq);
    return p && p.color === color && p.type === "p";
  });

  return { undevelopedMinors, queenMoved, canCastle, centerPawns };
}

function buildNextTurnWatchParagraph(
  game: Chess,
  history: Move[],
  playerColor: "w" | "b"
): { text: string; fact: string } {
  const turn = game.turn();
  const opp = turn === "w" ? "b" : "w";
  const sideLabel = turn === "w" ? "White" : "Black";
  const lastMove = history[history.length - 1];
  const tactics = detectAllTactics(game.fen());

  const checks = game.moves().filter((m) => m.includes("+") || m.includes("#")).slice(0, 2);
  const ownHanging = tactics.filter((t) => t.kind === "hanging_piece" && t.side === playerColor);
  const oppHanging = tactics.filter((t) => t.kind === "hanging_piece" && t.side === opp);
  const pinnedOrSkew = tactics.filter((t) => t.kind === "pin" || t.kind === "skewer");
  const forks = tactics.filter((t) => t.kind === "fork" || t.kind === "discovered_attack");

  if (game.isCheck()) {
    const fact = `${sideLabel} is currently in check; legal responses must capture the attacker, block, or move the king.`;
    return {
      text: `Watch immediately: ${sideLabel}'s king is in check right now. On your next turn you must capture the checking piece, block the line, or move your king to a safe square.`,
      fact,
    };
  }

  const watchItems: string[] = [];
  if (ownHanging.length) {
    watchItems.push(ownHanging[0].description);
  }
  if (pinnedOrSkew.length) {
    watchItems.push(pinnedOrSkew[0].description);
  }
  if (oppHanging.length) {
    watchItems.push(`Opportunity: ${oppHanging[0].description}`);
  }
  if (forks.length && watchItems.length < 2) {
    watchItems.push(forks[0].description);
  }

  if (watchItems.length > 0) {
    const summary = `On the next turn, watch for: ${watchItems.join(" ")}`;
    return { text: summary, fact: watchItems.join(" ") };
  }

  if (history.length === 0) {
    const fact = "Starting position: zero immediate threats or hanging pieces; main priority is central space and safe development.";
    return {
      text: "From the starting position there are no immediate captures or checks yet. Watch the center squares (e4, d4, e5, d5), avoid moving the same piece twice unnecessarily, and notice whether any move leaves the f2/f7 pawn vulnerable before you castle.",
      fact,
    };
  }

  const oppNote = lastMove
    ? `After ${lastMove.san}, check whether the moved piece attacks any undefended pawn or minor piece`
    : "Before moving, scan checks, captures, and threats";
  const checkNote = checks.length ? ` (forcing checks available: ${checks.join(", ")})` : "";
  const text = `${oppNote}${checkNote}, and double-check that your own piece is defended after moving.`;
  return {
    text,
    fact: `Live board scan for ${sideLabel} (${history.length} half-move(s)): no confirmed hanging pieces${checks.length ? `; forcing checks: ${checks.join(", ")}` : ""}.`,
  };
}

/**
 * Generates a natural, multi-part, board-grounded coaching answer from semantic concepts.
 * Never executes a move, never fabricates engine scores, and honestly declares its method.
 */
export function buildGroundedSemanticAnswer(params: {
  rawInput: string;
  classification: SemanticClassification;
  fen: string;
  history: Move[];
  playerColor: "w" | "b";
  learningProfile?: LearningProfile;
  evalHint?: string | null;
}): GroundedSemanticReply {
  const { classification, fen, history, playerColor, learningProfile, evalHint } = params;

  if (classification.needsClarification) {
    const msg =
      "I want to make sure I answer the right thing. Are you asking about (1) opening & piece development, (2) tactics or threats on the next turn, (3) king safety & castling, or (4) which move to play next?";
    return {
      text: msg,
      simpleText: msg,
      groundedFacts: [],
      concepts: [],
      isCompound: false,
      method: "rule-based-semantic",
      needsClarification: true,
    };
  }

  const game = new Chess(fen);
  const dev = getDevelopedInfo(game, playerColor);
  const sideLabel = playerColor === "w" ? "White" : "Black";
  const activeConcepts = new Set<ChessConcept>(
    classification.concepts.slice(0, 4).map((c) => c.concept)
  );

  const paragraphs: string[] = [];
  const facts: string[] = [];

  if (classification.isBeginnerPersona && (activeConcepts.has("queen_timing") || activeConcepts.has("opening_development"))) {
    paragraphs.push("Great beginner question.");
  }

  if (activeConcepts.has("queen_timing") || activeConcepts.has("opening_development")) {
    const devFact = `${sideLabel} still has ${dev.undevelopedMinors.length} minor piece(s) on the back rank${dev.undevelopedMinors.length ? ` (${dev.undevelopedMinors.join(", ")})` : ""}; queen already moved: ${dev.queenMoved ? "yes" : "no"}.`;
    facts.push(devFact);

    if (activeConcepts.has("queen_timing")) {
      const queenMsg = dev.queenMoved
        ? `Your queen has already entered the game early while ${dev.undevelopedMinors.length} minor piece(s) remain undeveloped. Be careful that lower-value enemy pawns, knights, or bishops don't keep attacking your queen and forcing it to retreat (losing tempo). Bring your remaining minor pieces out next.`
        : `You develop knights (and bishops) before your queen because your queen is worth 9 points — if you bring her out too early, your opponent can attack her with pawns, knights, or bishops (worth 1–3 points). You end up wasting turns ("losing tempo") moving your queen to safety while they freely develop pieces and take the center. In your current position, ${dev.undevelopedMinors.length > 0 ? `${dev.undevelopedMinors.length} minor piece(s) are still on the back rank (${dev.undevelopedMinors.slice(0, 2).join(", ")}${dev.undevelopedMinors.length > 2 ? ", ..." : ""})` : "all four minor pieces have already developed"}.`;
      paragraphs.push(queenMsg);
    } else {
      paragraphs.push(
        `Knights and bishops develop quickly toward the center, guard important squares, and clear your back rank so your king can castle safely. In this position, ${dev.undevelopedMinors.length > 0 ? `${sideLabel} still has ${dev.undevelopedMinors.length} undeveloped minor piece(s): ${dev.undevelopedMinors.join(", ")}.` : `${sideLabel}'s minor pieces are already developed — focus on castling and connecting rooks.`}`
      );
    }
  }

  if (activeConcepts.has("center_control")) {
    const fact = `Center pawns for ${sideLabel}: ${dev.centerPawns.length ? dev.centerPawns.join(", ") : "none yet"}.`;
    facts.push(fact);
    paragraphs.push(
      `Controlling e4, d4, e5, and d5 gives your pieces more room to move and limits your opponent. ${dev.centerPawns.length ? `${sideLabel} currently has pawn(s) on ${dev.centerPawns.join(" and ")}.` : `${sideLabel} does not yet have a pawn occupying the center squares.`}`
    );
  }

  if (activeConcepts.has("king_safety_castling")) {
    const castleFact = dev.canCastle.length
      ? `Legal castling available now: ${dev.canCastle.join(" or ")}.`
      : "Castling is not currently legal on this turn.";
    facts.push(castleFact);
    paragraphs.push(
      dev.canCastle.length
        ? `To keep your king safe, castling is legally available right now (${dev.canCastle.join(" or ")}), tucking the king behind pawns while activating your rook.`
        : `Keep pawns shielding your king and work toward castling once the squares between your king and rook are clear (and your king is not in check).`
    );
  }

  if (activeConcepts.has("tactics_motifs")) {
    const tactics = detectAllTactics(fen);
    if (tactics.length) {
      facts.push(tactics[0].description);
      paragraphs.push(`In the current position, I verified: ${tactics[0].description}`);
    } else {
      facts.push("No confirmed hanging pieces, pins, or skewers detected right now.");
      paragraphs.push(
        "Watch for forks (one piece attacking two targets), pins (a piece trapped in front of a more valuable one), skewers, and undefended pieces. None are confirmed on the board right now."
      );
    }
  }

  if (activeConcepts.has("piece_comparison")) {
    paragraphs.push(
      "Typical piece values are Pawn = 1, Knight = 3, Bishop = 3, Rook = 5, Queen = 9. Knights excel in closed, crowded positions and can jump over pieces; bishops thrive on open diagonals."
    );
    facts.push("Standard relative piece values: P=1, N=3, B=3, R=5, Q=9.");
  }

  if (activeConcepts.has("illegal_or_rules")) {
    const legalityMsg = game.isCheck()
      ? `${sideLabel}'s king is currently in check, so only moves that capture the attacker, block the check, or move the king are legal.`
      : "Every move must follow the piece's movement rules and must not leave your own king in check (for example, a pinned piece cannot step off the pin line).";
    facts.push(legalityMsg);
    paragraphs.push(legalityMsg);
  }

  if (activeConcepts.has("promotion_endgame")) {
    paragraphs.push(
      "When a pawn reaches the far rank (8th for White, 1st for Black), it must promote to a Queen, Rook, Bishop, or Knight. En passant lets a pawn capture an enemy pawn that just moved two squares past it."
    );
    facts.push("Rules: pawn promotion (Q/R/B/N) and en passant capture.");
  }

  if (activeConcepts.has("check_checkmate_draw") && !activeConcepts.has("next_turn_watch")) {
    const stateNote = game.isCheckmate()
      ? "The current position is checkmate."
      : game.isDraw()
      ? "The current position is a draw."
      : game.isCheck()
      ? `${sideLabel} is currently in check.`
      : "Neither king is currently in check.";
    facts.push(stateNote);
    paragraphs.push(`${stateNote} Check forces a legal defense; checkmate means no legal escape exists; stalemate is a draw when the side to move has no legal moves but is not in check.`);
  }

  if (activeConcepts.has("mistake_practice")) {
    const hasHistory = Boolean(
      learningProfile?.enabled &&
      (learningProfile.gamesPlayed > 0 || learningProfile.savedMistakes.length > 0)
    );
    if (hasHistory && learningProfile) {
      const mFact = `Recorded profile: ${learningProfile.gamesPlayed} game(s) played, ${learningProfile.commonMistakes.blunder} blunder(s), ${learningProfile.commonMistakes.mistake} mistake(s), ${learningProfile.savedMistakes.length} saved mistake drill(s).`;
      facts.push(mFact);
      paragraphs.push(
        `Based on your real recorded history (${learningProfile.gamesPlayed} game(s) played, ${learningProfile.commonMistakes.blunder} blunder(s), ${learningProfile.commonMistakes.mistake} mistake(s)), start by checking undefended pieces and opponent threats before every move — and replay your saved mistake drills in Practice.`
      );
    } else {
      facts.push("No analyzed game history recorded yet.");
      paragraphs.push(
        "You don't have analyzed game history yet, so I won't guess your weaknesses. As a habit before every move, check: (1) checks, (2) captures, and (3) whether your moved piece stays defended."
      );
    }
  }

  if (activeConcepts.has("position_eval") || activeConcepts.has("better_move_advice")) {
    if (evalHint) {
      facts.push(evalHint);
      paragraphs.push(evalHint);
    } else if (activeConcepts.has("better_move_advice")) {
      const legalCount = game.moves().length;
      facts.push(`${sideLabel} has ${legalCount} legal move(s) available in this position.`);
      paragraphs.push(
        `For your next move (${legalCount} legal options), prioritize safe minor-piece development, central control, and checking if any enemy piece is undefended. Open Beginner Mode or run Position Evaluation for a live Stockfish suggestion.`
      );
    }
  }

  // Always answer "what to watch for next turn" when asked (even in compound questions!)
  if (activeConcepts.has("next_turn_watch")) {
    const watch = buildNextTurnWatchParagraph(game, history, playerColor);
    facts.push(watch.fact);
    paragraphs.push(watch.text);
  }

  const text = paragraphs.join(" ");
  const simpleText = paragraphs.slice(0, 2).join(" ") || text;
  return {
    text,
    simpleText,
    groundedFacts: facts,
    concepts: Array.from(activeConcepts),
    isCompound: classification.isCompound,
    method: "rule-based-semantic",
    needsClarification: false,
  };
}
