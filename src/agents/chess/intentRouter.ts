// Unified deterministic intent router with contextual follow-up resolution.
// Consolidates control, coaching, accessibility, threat/analysis, follow-ups,
// and legal-move NLP into one ordered priority pipeline.
// Never mutates the game or converts ambiguous questions into moves.

import { Chess } from "chess.js";
import type { PieceSymbol } from "chess.js";
import { parseCoach } from "../../beginnerCoach";
import { confirmation, parseControl } from "../../handsFreeCommands";
import { parseVoiceToMove } from "../../nlp";
import { parseAssistance } from "../../voiceAssistance";
import { classifySemanticIntent, isLikelyConversationalQuestion } from "./semanticClassifier";
import type { IntentRouter, MemorySnapshot } from "../core/types";
import type { ChessIntent, ChessStateSnapshot } from "./types";

const PIECE_WORDS: Record<string, PieceSymbol> = {
  pawn: "p",
  pawns: "p",
  knight: "n",
  knights: "n",
  horse: "n",
  horses: "n",
  bishop: "b",
  bishops: "b",
  rook: "r",
  rooks: "r",
  queen: "q",
  queens: "q",
  king: "k",
  kings: "k",
};

function clean(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[.,?!;:"'()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export class ChessIntentRouter implements IntentRouter<ChessStateSnapshot, ChessIntent> {
  route(input: string, state: ChessStateSnapshot, _memory: MemorySnapshot): ChessIntent {
    const text = clean(input);
    if (!text) return { kind: "unknown", raw: input };

    // 1. Explicit confirmations (highest priority for safety)
    const decision = confirmation(input);
    if (decision) return { kind: "confirmation", decision };

    // 1b. Greetings, wake words, gratitude & unrelated chatter (NEVER pass to chess move parser!)
    if (
      /^(?:hey google|ok google|okay google|hey siri|hi siri|alexa|hey alexa|cortana|hello|hi|hey|yo|hiya|greetings|good (?:morning|afternoon|evening|night)|how are you(?: doing)?|who are you|what is your name|thanks|thank you(?: so much)?|cheers|got it|nice|cool|awesome|great|sounds good|ok thanks|okay thanks)$/.test(
        text
      ) ||
      /^(?:hey|ok|okay)\s+(?:google|siri|alexa|assistant|computer)\b/.test(text)
    ) {
      return { kind: "greeting" };
    }
    if (
      /\b(?:weather|temperature|rain|forecast|news|headline|stock price|bitcoin|crypto|cricket|football|score of|movie|song|play music|spotify|youtube|alarm|timer|reminder|email|whatsapp|message|joke|story|recipe|capital of|who won|what time|today'?s date)\b/.test(
        text
      )
    ) {
      return { kind: "off_topic", raw: input };
    }

    // 2. Exact game/navigation controls
    const control = parseControl(input);
    if (control) return { kind: "control", action: control };

    // 3. Contextual follow-ups (never treated as game-modifying moves)
    if (/^(?:why|why is that|why that|why that move|why so|why did (?:that|it|you) (?:happen|play that|do that)|reason|how come)$/.test(text)) {
      return { kind: "followup_why" };
    }
    if (/^(?:explain (?:that |it )?again|repeat (?:that|your answer|explanation|please)|say (?:that |it )?again|what did you say|come again|pardon)$/.test(text)) {
      return { kind: "followup_repeat" };
    }
    if (/^(?:explain (?:it |that )?(?:more )?simply|simpler|in simple words|simple version|eli5|for a beginner|make it simpler|break (?:it|that) down|easy explanation)$/.test(text)) {
      return { kind: "followup_simpler" };
    }

    // 3b. Compound multi-concept questions ALWAYS go to semantic decomposition first,
    // so a single substring match (like "is my king safe") never swallows the other clause(s).
    const semEarly = classifySemanticIntent(input);
    const hasConceptualCue =
      /\b(?:why|before|after|watch|mistake|blunder|beginner|new to chess|explain|teach|principle|instead|safer|difference|worth|value|better|worse|how|when|where|threat|danger|risk)\b/i.test(
        input
      );
    const isPoliteMoveCommand =
      /^(?:can|could|would)\s+(?:you|we|i)\s+(?:please\s+)?(?:play|move|push|take|capture|castle)\b/i.test(
        input.trim()
      ) && !hasConceptualCue;
    if (!isPoliteMoveCommand && semEarly.isQuestion && semEarly.concepts.length >= 2 && semEarly.isCompound) {
      return {
        kind: "semantic_question",
        raw: input,
        concepts: semEarly.concepts.map((c) => c.concept),
        isCompound: true,
        needsClarification: semEarly.needsClarification,
      };
    }

    // 3c. Single-intent conversational NLU variations (offline-first, deterministic, no mutation)
    if (/(?:hint without revealing|hint no answer|subtle hint|clue without|don'?t tell me the (?:move|answer)|without giving (?:it |the answer )?away)/.test(text)) {
      return { kind: "soft_hint" };
    }
    if (/(?:safer way to protect|protect my king|keep my king safe|king safety|is my king safe|save my king)/.test(text)) {
      return { kind: "king_safety" };
    }
    if (/(?:based on my (?:previous|past) games|what should i practice|recommend practice|practice today|what should i study)/.test(text)) {
      return { kind: "practice_recommendation" };
    }
    if (/(?:explain my mistakes|my mistakes like|like (?:i am |i'm )?a (?:complete )?beginner|what mistakes do i make)/.test(text)) {
      return { kind: "explain_mistakes_simple" };
    }
    const whatIfMatch = text.match(
      /(?:what would happen if i moved|what if i move|what if i moved|if i move)\s+(?:my|the)?\s*(pawn|knight|horse|bishop|rook|queen|king)/
    );
    if (whatIfMatch) {
      return { kind: "what_if", piece: PIECE_WORDS[whatIfMatch[1]] };
    }
    const cantMoveMatch = text.match(
      /(?:don'?t understand )?why (?:can'?t|cannot|can not) (?:my|the)?\s*(pawn|knight|horse|bishop|rook|queen|king)\s+move/
    );
    if (cantMoveMatch) {
      return { kind: "piece_status", piece: PIECE_WORDS[cantMoveMatch[1]] };
    }
    const cantMoveAlt = text.match(
      /why (?:my|the)\s*(pawn|knight|horse|bishop|rook|queen|king)\s+(?:cannot|can'?t|won'?t)\s+move/
    );
    if (cantMoveAlt) {
      return { kind: "piece_status", piece: PIECE_WORDS[cantMoveAlt[1]] };
    }

    // 4. Contextual piece inspection: "what about my knight?" / "how is my queen?"
    const pieceMatch = text.match(
      /^(?:what about|how is|how are|check|where are|status of|tell me about)\s+(?:my|our|the)?\s*(pawn|pawns|knight|knights|horse|horses|bishop|bishops|rook|rooks|queen|queens|king|kings)$/
    );
    if (pieceMatch) {
      return { kind: "piece_status", piece: PIECE_WORDS[pieceMatch[1]] };
    }

    // 5. Previous / player's / opponent's previous move questions (including natural incomplete forms)
    if (
      /(?:opponent|black|white|computer|ai)(?:\s+s|'s)?\s+(?:last|previous|latest)\s+move/.test(
        text
      ) ||
      /\btheir\s+(?:last|previous|latest)\s+move/.test(text) ||
      /^(?:what did (?:my opponent|the computer|they|black|white) (?:just )?(?:play|move)|what was (?:my opponent|the computer)(?:\s+s|'s)? (?:last|previous) move)$/.test(
        text
      )
    ) {
      return { kind: "previous_move", target: "opponent_last" };
    }
    if (/(?:why is (?:this|that|my|the)?\s*(?:move)?\s*illegal|why can\s*t i (?:play|make) (?:this|that)(?: move)?|why (?:is that|was that) not legal|illegal move reason)/.test(text)) {
      return { kind: "illegal_move_reason", raw: input };
    }
    if (
      /^(?:what happened (?:in|on|with) my (?:last|previous)(?: move)?|explain my (?:last|previous)(?: move)?|my (?:last|previous)(?: move)?|why did i play that|how was my (?:last|previous)(?: move)?)$/.test(
        text
      )
    ) {
      return { kind: "previous_move", target: "player_last" };
    }
    if (
      /^(?:explain (?:the |that )?(?:last|previous|latest|recent)(?: move)?|what happened (?:in|on|with)?(?: the)? (?:last|previous)(?: move)?|why this move|why that|explain move|explain that|what was (?:that|the last(?: move)?)|tell me about (?:the )?(?:last|previous)(?: move)?)$/.test(
        text
      )
    ) {
      return { kind: "previous_move", target: "last" };
    }

    // 6. Analysis, threats, better-move & summary queries
    if (/^(?:compare moves|compare top moves|candidate moves|why is .* better|top moves|show alternatives|alternatives)$/.test(text)) {
      return { kind: "compare_moves" };
    }
    if (/^(?:is there a better move|better move|any better move|what would be better|could i do better|did i miss a better move|what next|what'?s next|what should i play next|best move)$/.test(text)) {
      return { kind: "better_move" };
    }
    if (/^(?:any threats|threats|what are the threats|am i hanging anything|hanging pieces|tactics here|check threats|scan threats|what is threatened|find tactics|any danger|am i safe|is anything hanging)$/.test(text)) {
      return { kind: "analysis_threats" };
    }
    if (/^(?:evaluate|eval|evaluate position|evaluation|who is winning|how am i doing|who is better|score|position evaluation|who has the advantage)$/.test(text)) {
      return { kind: "analysis_eval" };
    }
    if (/^(?:summary|position summary|check my position|analyze my position|analyse my position|overview|how is the board|read position)$/.test(text)) {
      return { kind: "position_summary" };
    }

    // 7. Strict read-only accessibility queries
    const assistance = parseAssistance(input);
    if (assistance) return { kind: "assistance", query: assistance };

    // 8. Beginner coach commands & lessons
    const coach = parseCoach(input);
    if (coach) return { kind: "coach", command: coach };

    // 8b. Semantic compound/paraphrased question gate BEFORE executable move parser!
    // Allows short polite move commands ("Can you play knight to C3?") to proceed to move NLP,
    // while keeping coaching/conceptual/compound questions strictly read-only.
    if (!isPoliteMoveCommand && isLikelyConversationalQuestion(input) && semEarly.concepts.length > 0) {
      return {
        kind: "semantic_question",
        raw: input,
        concepts: semEarly.concepts.map((c) => c.concept),
        isCompound: semEarly.isCompound,
        needsClarification: semEarly.needsClarification,
      };
    }

    // 9. Check chess move NLP against current legal position
    try {
      const game = new Chess(state.fen);
      const nlp = parseVoiceToMove(input, game);
      if (nlp.action === "move" || nlp.action === "ambiguous" || nlp.action === "global_command") {
        return { kind: "move", result: nlp };
      }
    } catch {
      // Ignore invalid FEN and fall through to unknown.
    }

    // 10. Final semantic rescue for short non-question phrases (e.g., "early queen risk", "king safety tips")
    if (semEarly.concepts.length > 0 && !semEarly.needsClarification) {
      return {
        kind: "semantic_question",
        raw: input,
        concepts: semEarly.concepts.map((c) => c.concept),
        isCompound: semEarly.isCompound,
        needsClarification: false,
      };
    }

    return { kind: "unknown", raw: input };
  }
}
