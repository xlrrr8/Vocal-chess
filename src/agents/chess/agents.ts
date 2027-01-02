// Four functional, deterministic tool-grounded chess agents built on agents/core:
//   1. GameplayAgent      — legal moves, game controls, history & turn state
//   2. AnalysisAgent      — Stockfish evaluations, threats, tactics & better moves
//   3. CoachingAgent      — rules, contextual follow-ups (why/simpler/repeat/piece) & guidance
//   4. AccessibilityAgent — board narration, piece locations, legal moves & threat summaries
//
// All responses are deterministically composed from validated chess.js / Stockfish tool outputs.

import { Chess } from "chess.js";
import type { Move, PieceSymbol } from "chess.js";
import { COACH_HELP, lesson } from "../../beginnerCoach";
import { CONTROL_HELP } from "../../handsFreeCommands";
import { formatEngineScore, scoreToComparableCp } from "../../engine/uciParser";
import { detectAllTactics } from "../../engine/tactics";
import { explainIllegalMove } from "../../chess/relationalNlp";
import { buildGroundedSemanticAnswer, classifySemanticIntent, simplifyForBeginner } from "./semanticClassifier";
import type { DetectedMotif } from "../../engine/tactics";
import type { EngineEvalResult } from "../../engine/types";
import type { PositionSummary } from "../../engine/agentInterfaces";
import type { Agent, AgentRequest, AgentResponse } from "../core/types";
import type { ChessIntent, ChessStateSnapshot, PieceStatusItem, ThreatSummary } from "./types";

const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: "pawn",
  n: "knight",
  b: "bishop",
  r: "rook",
  q: "queen",
  k: "king",
};

function ok(
  agentId: string,
  intentKind: string,
  text: string,
  groundedFacts: string[],
  extra: Partial<AgentResponse> = {}
): AgentResponse {
  return {
    ok: true,
    agentId,
    intentKind,
    text,
    groundedFacts,
    mutatesState: false,
    requiresConfirmation: false,
    stale: false,
    cancelled: false,
    ...extra,
  };
}

function getFenBeforeMoveIndex(history: Move[], index: number): string {
  const g = new Chess();
  for (let i = 0; i < index; i++) {
    const m = history[i];
    g.move({ from: m.from, to: m.to, ...(m.promotion ? { promotion: m.promotion } : {}) });
  }
  return g.fen();
}

function findTargetMove(
  history: Move[],
  color: "w" | "b",
  target: "last" | "player_last" | "opponent_last"
): { move: Move; index: number } | null {
  if (!history.length) return null;
  if (target === "last") {
    return { move: history[history.length - 1], index: history.length - 1 };
  }
  const matchColor = target === "opponent_last" ? (color === "w" ? "b" : "w") : color;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].color === matchColor) {
      return { move: history[i], index: i };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 1. Gameplay Agent
// ---------------------------------------------------------------------------
export const gameplayAgent: Agent<ChessStateSnapshot, ChessIntent> = {
  id: "gameplay-agent",
  role: "gameplay",
  description: "Handles validated chess moves, game controls, and confirmation intents.",
  supportedIntents: ["confirmation", "control", "move"],
  canHandle: (intent) =>
    intent.kind === "confirmation" ||
    intent.kind === "control" ||
    intent.kind === "move",
  async run(request) {
    const { intent } = request;
    if (intent.kind === "confirmation") {
      return ok(
        this.id,
        intent.kind,
        intent.decision === "yes" ? "Confirmed." : "Cancelled.",
        [`Confirmation decision: ${intent.decision}.`],
        { data: intent, mutatesState: intent.decision === "yes", requiresConfirmation: false }
      );
    }
    if (intent.kind === "control") {
      const destructive = ["restart", "undo", "home", "modes"].includes(intent.action);
      return ok(
        this.id,
        intent.kind,
        `Control command: ${intent.action}.`,
        [`Control action recognized: ${intent.action}.`],
        { data: intent, mutatesState: true, requiresConfirmation: destructive }
      );
    }
    if (intent.kind === "move") {
      const r = intent.result;
      if (r.action === "ambiguous") {
        return ok(this.id, intent.kind, r.interpretationFeedback, [r.interpretationFeedback], {
          data: r,
          mutatesState: false,
          requiresConfirmation: true,
        });
      }
      if (r.action === "global_command") {
        return ok(this.id, intent.kind, r.interpretationFeedback, [r.interpretationFeedback], {
          data: r,
          mutatesState: true,
          requiresConfirmation: r.globalCommand === "newgame" || r.globalCommand === "undo",
        });
      }
      return ok(this.id, intent.kind, r.interpretationFeedback, [r.interpretationFeedback], {
        data: r,
        mutatesState: r.action === "move",
        requiresConfirmation: false,
      });
    }
    return ok(this.id, intent.kind, "Unsupported gameplay intent.", []);
  },
};

// ---------------------------------------------------------------------------
// 2. Analysis Agent
// ---------------------------------------------------------------------------
export const analysisAgent: Agent<ChessStateSnapshot, ChessIntent> = {
  id: "analysis-agent",
  role: "analysis",
  description: "Provides Stockfish/engine evaluations, threats, tactical scans, and better-move recommendations.",
  supportedIntents: ["analysis_eval", "analysis_threats", "better_move", "compare_moves", "position_summary"],
  canHandle: (intent) =>
    intent.kind === "analysis_eval" ||
    intent.kind === "analysis_threats" ||
    intent.kind === "better_move" ||
    intent.kind === "compare_moves" ||
    intent.kind === "position_summary",
  async run(request: AgentRequest<ChessStateSnapshot, ChessIntent>) {
    const { intent, state, callTool } = request;

    if (intent.kind === "analysis_threats") {
      const tactics = detectAllTactics(state.fen);
      const res = await callTool<{ fen: string }, ThreatSummary>("detect_threats_and_tactics", {
        fen: state.fen,
      });
      const confirmed = tactics.filter((t) => t.confidence === "confirmed");
      const opportunities = tactics.filter((t) => t.confidence === "opportunity");
      const facts: string[] = [];
      if (res.ok && res.data?.sideInCheck) {
        facts.push(`${res.data.sideInCheck === "w" ? "White" : "Black"} is currently in check.`);
      }
      for (const m of confirmed.slice(0, 4)) facts.push(`Confirmed: ${m.description}`);
      for (const m of opportunities.slice(0, 3)) facts.push(m.description);
      if (!facts.length) {
        facts.push("No confirmed hanging pieces, pins, skewers, or obvious fork/discovered-attack opportunities detected.");
      }
      const simpleText = confirmed.length
        ? confirmed[0].description
        : opportunities.length
        ? opportunities[0].description
        : "No immediate tactical threats were detected.";
      return ok(this.id, intent.kind, facts.join(" "), facts, {
        simpleText,
        topic: "threats",
        data: { confirmed, opportunities } as { confirmed: DetectedMotif[]; opportunities: DetectedMotif[] },
      });
    }

    if (intent.kind === "compare_moves") {
      const res = await callTool<
        { fen: string; depth?: number; multiPv?: number },
        { evalResult: EngineEvalResult; bestMoveSan: string | null }
      >("evaluate_position", { fen: state.fen, multiPv: 2 });
      if (!res.ok || !res.data) {
        return ok(this.id, intent.kind, res.groundedFacts[0] || "Could not compare candidate moves.", res.groundedFacts);
      }
      const { evalResult, bestMoveSan } = res.data;
      const lines = evalResult.candidates;
      if (lines && lines.length >= 2) {
        const g = new Chess(state.fen);
        const toSan = (uci: string) => {
          try {
            const copy = new Chess(g.fen());
            const m = copy.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
            return m ? m.san : uci;
          } catch {
            return uci;
          }
        };
        const first = lines[0];
        const second = lines[1];
        const san1 = toSan(first.bestMove);
        const san2 = toSan(second.bestMove);
        const diffCp = Math.abs(scoreToComparableCp(first.score) - scoreToComparableCp(second.score));
        const text = `${san1} (${formatEngineScore(first.score)}) is stronger than ${san2} (${formatEngineScore(second.score)}) by ~${diffCp} cp (${evalResult.backend}, depth ${evalResult.depth}).`;
        const facts = [
          `Top candidate: ${san1} (${formatEngineScore(first.score)}).`,
          `Second candidate: ${san2} (${formatEngineScore(second.score)}).`,
          `Gap: ~${diffCp} cp.`,
        ];
        return ok(this.id, intent.kind, text, facts, {
          simpleText: `${san1} looks better than ${san2}.`,
          topic: "compare_moves",
          entity: san1,
          data: res.data,
        });
      }
      const singleText = bestMoveSan
        ? `Top engine choice is ${bestMoveSan} (${formatEngineScore(evalResult.score)}). MultiPV comparison is available when Stockfish WASM is active.`
        : "No candidate move comparison available.";
      return ok(this.id, intent.kind, singleText, res.groundedFacts, {
        simpleText: singleText,
        topic: "compare_moves",
        entity: bestMoveSan ?? undefined,
        data: res.data,
      });
    }

    if (intent.kind === "position_summary") {
      const lastSan = state.history[state.history.length - 1]?.san;
      const res = await callTool<{ fen: string; lastMoveSan?: string }, PositionSummary>(
        "get_position_summary",
        { fen: state.fen, lastMoveSan: lastSan }
      );
      if (!res.ok || !res.data) {
        return ok(this.id, intent.kind, "Unable to summarize the position.", []);
      }
      const motifNote = res.data.motifs.length
        ? ` ${res.data.motifs[0].description}`
        : "";
      const text = `${res.groundedFacts.join(" ")}${motifNote}`;
      const simpleText = res.data.materialDeltaCp === 0
        ? `Both sides have equal material in the ${res.data.phase}.`
        : `${res.data.materialDeltaCp > 0 ? "White" : "Black"} is ahead in material in the ${res.data.phase}.`;
      return ok(this.id, intent.kind, text, [...res.groundedFacts, ...(res.data.motifs.map((m) => m.description))], {
        simpleText,
        topic: "position",
        data: res.data,
      });
    }

    if (intent.kind === "analysis_eval") {
      const res = await callTool<
        { fen: string; depth?: number },
        { evalResult: EngineEvalResult; bestMoveSan: string | null }
      >("evaluate_position", { fen: state.fen });
      if (!res.ok || !res.data) {
        return ok(this.id, intent.kind, res.groundedFacts[0] || "Evaluation is unavailable right now.", res.groundedFacts);
      }
      const { evalResult, bestMoveSan } = res.data;
      const scoreText = formatEngineScore(evalResult.score);
      const bestText = bestMoveSan ? ` Top move: ${bestMoveSan}.` : "";
      const text = `Engine evaluation (${evalResult.backend}, depth ${evalResult.depth}): ${scoreText}.${bestText}`;
      const simpleText =
        evalResult.score.type === "mate"
          ? `There is a forced checkmate line (${scoreText}).${bestText}`
          : Math.abs(evalResult.score.value) < 60
          ? `The position looks roughly equal.${bestText}`
          : `${evalResult.score.value > 0 ? "White" : "Black"} has an advantage (${scoreText}).${bestText}`;
      return ok(this.id, intent.kind, text, res.groundedFacts, {
        simpleText,
        topic: "evaluation",
        data: res.data,
      });
    }

    // intent.kind === "better_move"
    if (!state.hintsEnabled && state.mode === "beginner") {
      return ok(
        this.id,
        intent.kind,
        "Suggested moves are currently off. Enable hints to ask for better moves.",
        ["Hints are disabled in Beginner mode settings."]
      );
    }

    const res = await callTool<
      { fen: string; depth?: number },
      { evalResult: EngineEvalResult; bestMoveSan: string | null }
    >("evaluate_position", { fen: state.fen });
    if (!res.ok || !res.data || !res.data.bestMoveSan) {
      return ok(this.id, intent.kind, res.groundedFacts[0] || "No legal move suggestion is available.", res.groundedFacts);
    }
    const { evalResult, bestMoveSan } = res.data;
    const text = `Consider ${bestMoveSan} (eval ${formatEngineScore(evalResult.score)}, ${evalResult.backend} depth ${evalResult.depth}).`;
    const simpleText = `Try looking at ${bestMoveSan}.`;
    return ok(this.id, intent.kind, text, res.groundedFacts, {
      simpleText,
      topic: "better_move",
      entity: bestMoveSan,
      data: res.data,
    });
  },
};

// ---------------------------------------------------------------------------
// 3. Coaching Agent (contextual follow-ups, rules, piece status, previous move)
// ---------------------------------------------------------------------------
export const coachingAgent: Agent<ChessStateSnapshot, ChessIntent> = {
  id: "coaching-agent",
  role: "coaching",
  description: "Provides beginner-friendly coaching, contextual follow-ups, piece inspection, and move explanations.",
  supportedIntents: [
    "coach",
    "previous_move",
    "illegal_move_reason",
    "semantic_question",
    "piece_status",
    "king_safety",
    "what_if",
    "soft_hint",
    "explain_mistakes_simple",
    "practice_recommendation",
    "followup_why",
    "followup_repeat",
    "followup_simpler",
    "greeting",
    "off_topic",
    "unknown",
  ],
  canHandle: (intent) =>
    intent.kind === "coach" ||
    intent.kind === "previous_move" ||
    intent.kind === "illegal_move_reason" ||
    intent.kind === "semantic_question" ||
    intent.kind === "piece_status" ||
    intent.kind === "king_safety" ||
    intent.kind === "what_if" ||
    intent.kind === "soft_hint" ||
    intent.kind === "explain_mistakes_simple" ||
    intent.kind === "practice_recommendation" ||
    intent.kind === "followup_why" ||
    intent.kind === "followup_repeat" ||
    intent.kind === "followup_simpler" ||
    intent.kind === "greeting" ||
    intent.kind === "off_topic" ||
    intent.kind === "unknown",
  async run(request: AgentRequest<ChessStateSnapshot, ChessIntent>) {
    const { intent, state, callTool, memorySnapshot } = request;

    if (intent.kind === "king_safety") {
      const g = new Chess(state.fen);
      const inCheck = g.isCheck();
      const legal = g.moves();
      const canCastle = legal.filter((m) => m.startsWith("O-O"));
      const threats = await request.collaborate("analysis-agent", { kind: "analysis_threats" });
      const facts: string[] = [];
      facts.push(
        inCheck
          ? `${state.playerColor === "w" ? "White" : "Black"} is currently in check.`
          : "Your king is not currently in check."
      );
      if (canCastle.length > 0) {
        facts.push(`Castling is legally available (${canCastle.join(" or ")}) to improve king safety.`);
      }
      if (threats.ok && threats.groundedFacts.length > 0) {
        facts.push(threats.groundedFacts[0]);
      }
      return ok(this.id, intent.kind, facts.join(" "), facts, {
        simpleText: canCastle.length
          ? "Consider castling to tuck your king behind pawns."
          : inCheck
          ? "Your king is in check. Move it, block, or capture the attacker."
          : "Keep pawns guarding your king and watch for open lines.",
        topic: "king_safety",
      });
    }

    if (intent.kind === "soft_hint") {
      const tactics = detectAllTactics(state.fen);
      const g = new Chess(state.fen);
      const opp = g.turn() === "w" ? "b" : "w";
      const oppHanging = tactics.find((t) => t.kind === "hanging_piece" && t.side === opp);
      const ownHanging = tactics.find((t) => t.kind === "hanging_piece" && t.side === g.turn());
      const forkOpp = tactics.find((t) => t.kind === "fork");
      const discOpp = tactics.find((t) => t.kind === "discovered_attack");

      let hintText = "Look for checks, captures, and threats before committing to a move — especially central control and piece development.";
      if (g.isCheck()) {
        hintText = "Your king is in check. Check whether you can capture the attacker, block the line, or step to a safe square.";
      } else if (ownHanging) {
        hintText = "One of your pieces is currently undefended and under attack. Check if it needs to move or be protected.";
      } else if (oppHanging) {
        hintText = "Take a close look at your opponent's undefended pieces — there may be a safe capture available.";
      } else if (forkOpp) {
        hintText = "Look for a move that attacks two valuable enemy targets at the same time.";
      } else if (discOpp) {
        hintText = "See if moving a front piece reveals an attack from a bishop, rook, or queen behind it.";
      }
      return ok(this.id, intent.kind, hintText, [hintText], {
        simpleText: hintText,
        topic: "soft_hint",
      });
    }

    if (intent.kind === "what_if") {
      if (!intent.piece) {
        return ok(this.id, intent.kind, "Tell me which piece you are considering, for example: what if I move my knight?", []);
      }
      const res = await callTool<{ fen: string; color: "w" | "b"; piece: PieceSymbol }, PieceStatusItem[]>(
        "get_piece_status",
        { fen: state.fen, color: state.playerColor, piece: intent.piece }
      );
      if (!res.ok || !res.data?.length) {
        return ok(this.id, intent.kind, `You do not have a ${PIECE_NAMES[intent.piece]} available on the board.`, res.groundedFacts);
      }
      const evalCollab = await request.collaborate("analysis-agent", { kind: "better_move" });
      const facts = [...res.groundedFacts];
      if (evalCollab.ok && evalCollab.groundedFacts.length) {
        facts.push(evalCollab.groundedFacts[0]);
      }
      return ok(this.id, intent.kind, facts.join(" "), facts, {
        simpleText: res.groundedFacts[0],
        topic: "what_if",
        entity: PIECE_NAMES[intent.piece],
      });
    }

    if (intent.kind === "explain_mistakes_simple") {
      const sum = await callTool<
        { profile?: ChessStateSnapshot["learningProfile"] },
        {
          enabled: boolean;
          hasHistory: boolean;
          blunders: number;
          mistakes: number;
          inaccuracies: number;
          topWeakness: string | null;
        }
      >("get_learning_summary", { profile: state.learningProfile });

      const tip =
        "For a beginner, check three simple things before every move: (1) Am I leaving a piece unprotected? (2) Does my opponent have a check or capture? (3) Am I improving king safety and center control?";

      if (!sum.ok || !sum.data?.hasHistory) {
        const honest = `${sum.groundedFacts[0] || "Not enough recorded game history yet."} ${tip}`;
        return ok(this.id, intent.kind, honest, [...sum.groundedFacts, tip], {
          simpleText: tip,
          topic: "explain_mistakes_simple",
        });
      }

      const d = sum.data;
      const weaknessNote = d.topWeakness
        ? ` Your most frequent recorded pattern is ${d.topWeakness}.`
        : "";
      const text = `From your recorded games: ${d.blunders} blunder(s), ${d.mistakes} mistake(s), and ${d.inaccuracies} inaccuracy/inaccuracies.${weaknessNote} ${tip}`;
      return ok(this.id, intent.kind, text, [...sum.groundedFacts, tip], {
        simpleText: text,
        topic: "explain_mistakes_simple",
      });
    }

    if (intent.kind === "practice_recommendation") {
      const sum = await callTool<
        { profile?: ChessStateSnapshot["learningProfile"] },
        {
          enabled: boolean;
          hasHistory: boolean;
          savedMistakeCount: number;
          blunders: number;
          mistakes: number;
          topOpening: string | null;
          topWeakness: string | null;
          recommendedCategory: "mistake_revision" | "tactical" | "opening";
        }
      >("get_learning_summary", { profile: state.learningProfile });

      if (!sum.ok || !sum.data?.hasHistory) {
        const msg =
          "I don't have enough recorded game history yet to personalize your practice. Play and analyze a game first, or click Start Practice for a curated tactical puzzle.";
        return ok(this.id, intent.kind, msg, [msg], {
          simpleText: msg,
          topic: "practice_recommendation",
        });
      }

      const d = sum.data;
      let rec: string;
      if (d.recommendedCategory === "mistake_revision") {
        rec = `You have ${d.savedMistakeCount} saved mistake(s) from analyzed games. Practice Mistake Revision first in the Learning & Practice panel to replay those exact positions.`;
      } else if (d.recommendedCategory === "tactical") {
        rec = `Your history shows ${d.blunders} blunder(s) and ${d.mistakes} mistake(s)${d.topWeakness ? ` (often ${d.topWeakness})` : ""}. Focus on Tactical Puzzles today to sharpen threat checks.`;
      } else {
        rec = `Your games show few tactical blunders so far${d.topOpening ? ` (favorite opening: ${d.topOpening})` : ""}. Try Opening Practice and raise difficulty when ready.`;
      }
      return ok(this.id, intent.kind, rec, [...sum.groundedFacts, rec], {
        simpleText: rec,
        topic: "practice_recommendation",
      });
    }

    if (intent.kind === "followup_repeat") {
      if (!memorySnapshot.lastResponseText) {
        return ok(this.id, intent.kind, "I haven't explained anything yet. Ask about your position, a move, or chess rules.", []);
      }
      return ok(
        this.id,
        intent.kind,
        memorySnapshot.lastResponseText,
        [...memorySnapshot.lastGroundedFacts],
        {
          simpleText: memorySnapshot.lastSimpleText ?? memorySnapshot.lastResponseText,
          topic: memorySnapshot.lastTopic ?? undefined,
          entity: memorySnapshot.lastEntity ?? undefined,
        }
      );
    }

    if (intent.kind === "followup_simpler") {
      if (!memorySnapshot.lastResponseText) {
        return ok(this.id, intent.kind, "Ask a question first, then I can explain it more simply.", []);
      }
      const candidateSimple = memorySnapshot.lastSimpleText || "";
      const simplified =
        candidateSimple && candidateSimple.trim() !== memorySnapshot.lastResponseText.trim()
          ? candidateSimple
          : simplifyForBeginner(memorySnapshot.lastResponseText);
      return ok(
        this.id,
        intent.kind,
        simplified,
        [...memorySnapshot.lastGroundedFacts],
        {
          simpleText: simplified,
          topic: memorySnapshot.lastTopic ?? undefined,
          entity: memorySnapshot.lastEntity ?? undefined,
        }
      );
    }

    if (intent.kind === "followup_why") {
      // Collaborate with analysis-agent (bounded, non-recursive) for grounded threat context.
      if (state.history.length > 0) {
        const idx = state.history.length - 1;
        const beforeFen = getFenBeforeMoveIndex(state.history, idx);
        const move = state.history[idx];
        const moveRes = await callTool<
          { beforeFen: string; move: Move },
          { explanation: string; simpleExplanation: string }
        >("explain_move_facts", { beforeFen, move });

        const analysisCollab = await request.collaborate("analysis-agent", {
          kind: "analysis_threats",
        });

        const facts = [...moveRes.groundedFacts];
        let threatNote = "";
        if (analysisCollab.ok && analysisCollab.groundedFacts.length > 0) {
          const firstThreat = analysisCollab.groundedFacts[0];
          if (!/no confirmed hanging/i.test(firstThreat)) {
            facts.push(firstThreat);
            threatNote = ` ${firstThreat}`;
          }
        }
        const text =
          moveRes.ok && moveRes.data
            ? `${moveRes.data.explanation}${threatNote}`
            : memorySnapshot.lastResponseText || "No recent move context is available to explain.";
        return ok(this.id, intent.kind, text, facts, {
          simpleText: moveRes.data?.simpleExplanation ?? text,
          topic: "why",
          entity: move.san,
        });
      }
      return ok(
        this.id,
        intent.kind,
        memorySnapshot.lastResponseText || "No moves have been played yet, so there is nothing to explain yet.",
        [...memorySnapshot.lastGroundedFacts]
      );
    }

    if (intent.kind === "piece_status") {
      const res = await callTool<
        { fen: string; color: "w" | "b"; piece: PieceSymbol },
        PieceStatusItem[]
      >("get_piece_status", {
        fen: state.fen,
        color: state.playerColor,
        piece: intent.piece,
      });
      if (!res.ok) {
        return ok(this.id, intent.kind, "I couldn't inspect that piece right now.", []);
      }
      const text = res.groundedFacts.join(" ");
      const first = res.data?.[0];
      const simpleText = first
        ? `Your ${PIECE_NAMES[intent.piece]} on ${first.square} is ${first.attackedByOpponent && !first.defendedByOwn ? "in danger" : "safe"}.`
        : text;
      return ok(this.id, intent.kind, text, res.groundedFacts, {
        simpleText,
        topic: "piece_status",
        entity: PIECE_NAMES[intent.piece],
        data: res.data,
      });
    }

    if (intent.kind === "greeting") {
      const turnSide = state.fen.split(" ")[1] === "b" ? "Black" : "White";
      const msg = state.history.length
        ? `Hello! It's ${turnSide}'s turn. Say a move, ask "explain last", or ask if there are any threats.`
        : `Hi there! Ready when you are — it's ${turnSide} to move, or ask me for an opening hint.`;
      return ok(this.id, intent.kind, msg, [msg], {
        simpleText: msg,
        spokenText: msg,
        topic: "greeting",
      });
    }

    if (intent.kind === "off_topic") {
      const msg = "That sounded unrelated to the board, so I didn't touch your game. Whenever you're ready, say a chess move or ask about the position.";
      return ok(this.id, intent.kind, msg, [msg], {
        simpleText: msg,
        spokenText: msg,
        topic: "off_topic",
      });
    }

    if (intent.kind === "semantic_question") {
      const classification = classifySemanticIntent(intent.raw);
      let evalHint: string | null = null;
      const wantsEval = classification.concepts.some(
        (c) =>
          c.concept === "position_eval" ||
          c.concept === "better_move_advice" ||
          c.concept === "material_vs_safety" ||
          c.concept === "choice_comparison"
      );
      if (wantsEval && (state.hintsEnabled || state.mode !== "beginner")) {
        const collab = await request.collaborate("analysis-agent", {
          kind: classification.concepts.some((c) => c.concept === "position_eval")
            ? "analysis_eval"
            : "better_move",
        });
        if (collab.ok && collab.groundedFacts.length > 0 && !/unavailable/i.test(collab.text)) {
          evalHint = collab.text;
        }
      }
      const reply = buildGroundedSemanticAnswer({
        rawInput: intent.raw,
        classification,
        fen: state.fen,
        history: state.history,
        playerColor: state.playerColor,
        learningProfile: state.learningProfile,
        evalHint,
      });
      return ok(this.id, intent.kind, reply.text, reply.groundedFacts, {
        simpleText: reply.simpleText,
        spokenText: reply.simpleText,
        topic: reply.concepts[0] ?? "semantic_clarification",
        data: {
          understandingMethod: reply.method,
          concepts: reply.concepts,
          isCompound: reply.isCompound,
          needsClarification: reply.needsClarification,
        },
        requiresConfirmation: false,
      });
    }

    if (intent.kind === "illegal_move_reason") {
      const sqs = Array.from(intent.raw.toLowerCase().matchAll(/\b([a-h][1-8])\b/g)).map((m) => m[1]);
      const pieceMatch = intent.raw.toLowerCase().match(/\b(pawn|knight|horse|bishop|rook|queen|king)\b/);
      const pieceMap: Record<string, PieceSymbol> = {
        pawn: "p",
        knight: "n",
        horse: "n",
        bishop: "b",
        rook: "r",
        queen: "q",
        king: "k",
      };
      const explanation = explainIllegalMove(state.fen, {
        from: sqs.length >= 2 ? sqs[0] : undefined,
        to: sqs.length >= 2 ? sqs[1] : sqs[0],
        piece: pieceMatch ? pieceMap[pieceMatch[1]] : undefined,
      });
      return ok(this.id, intent.kind, explanation, [explanation], {
        simpleText: explanation,
        spokenText: explanation,
        topic: "illegal_move",
      });
    }

    if (intent.kind === "previous_move") {
      const found = findTargetMove(state.history, state.playerColor, intent.target);
      if (!found) {
        return ok(
          this.id,
          intent.kind,
          intent.target === "player_last"
            ? "You haven't made a move yet. Play your opening move and I'll break it down for you."
            : intent.target === "opponent_last"
              ? "Your opponent hasn't made a move yet."
              : "No moves have been played yet — make a move first and I'll explain it.",
          []
        );
      }
      const beforeFen = getFenBeforeMoveIndex(state.history, found.index);
      const res = await callTool<
        { beforeFen: string; move: Move },
        { explanation: string; simpleExplanation: string }
      >("explain_move_facts", { beforeFen, move: found.move });
      if (!res.ok || !res.data) {
        return ok(this.id, intent.kind, "Could not analyze that move.", []);
      }

      // Enrich with live threat scan & engine context via bounded collaboration.
      const facts = [...res.groundedFacts];
      let depthNote = "";
      const threatCollab = await request.collaborate("analysis-agent", { kind: "analysis_threats" });
      if (threatCollab.ok && threatCollab.groundedFacts.length > 0) {
        const topThreat = threatCollab.groundedFacts[0];
        if (!/no confirmed hanging/i.test(topThreat)) {
          facts.push(topThreat);
          depthNote += ` ${topThreat}`;
        }
      }
      const evalCollab = await request.collaborate("analysis-agent", { kind: "analysis_eval" });
      if (evalCollab.ok && evalCollab.groundedFacts.length > 0) {
        const evalLine = evalCollab.groundedFacts[0];
        if (/eval|cp|mate|advantage|equal/i.test(evalLine)) {
          facts.push(evalLine);
          depthNote += ` ${evalLine}`;
        }
      }
      const nextFollow = " You can also ask \"why?\", \"explain it more simply\", or \"is there a better move?\".";
      return ok(this.id, intent.kind, `${res.data.explanation}${depthNote}${nextFollow}`, facts, {
        simpleText: res.data.simpleExplanation,
        spokenText: `${res.data.explanation}${depthNote}`,
        topic: "previous_move",
        entity: found.move.san,
        data: found.move,
      });
    }

    if (intent.kind === "coach") {
      const cmd = intent.command;
      if (cmd.kind === "last") {
        const found = findTargetMove(state.history, state.playerColor, "last");
        if (!found) return ok(this.id, intent.kind, "No move has been played yet.", []);
        const beforeFen = getFenBeforeMoveIndex(state.history, found.index);
        const res = await callTool<
          { beforeFen: string; move: Move },
          { explanation: string; simpleExplanation: string }
        >("explain_move_facts", { beforeFen, move: found.move });
        return ok(
          this.id,
          intent.kind,
          res.data?.explanation || "Could not explain the last move.",
          res.groundedFacts,
          { simpleText: res.data?.simpleExplanation, topic: "last_move", entity: found.move.san }
        );
      }
      if (cmd.kind === "hint") {
        if (!state.hintsEnabled) {
          return ok(this.id, intent.kind, "Suggested moves are off. Enable hints first.", []);
        }
        const evalRes = await callTool<
          { fen: string; depth?: number },
          { evalResult: EngineEvalResult; bestMoveSan: string | null }
        >("evaluate_position", { fen: state.fen });
        if (!evalRes.ok || !evalRes.data?.bestMoveSan) {
          return ok(this.id, intent.kind, "No legal hint is available.", evalRes.groundedFacts);
        }
        const san = evalRes.data.bestMoveSan;
        const text = `Consider ${san} (eval ${formatEngineScore(evalRes.data.evalResult.score)}, ${evalRes.data.evalResult.backend} depth ${evalRes.data.evalResult.depth}).`;
        return ok(this.id, intent.kind, text, evalRes.groundedFacts, {
          simpleText: `Try ${san}.`,
          topic: "hint",
          entity: san,
          data: evalRes.data,
        });
      }
      if (cmd.kind === "hide" || cmd.kind === "hints" || cmd.kind === "difficulty") {
        return ok(this.id, intent.kind, `Coach setting command: ${cmd.kind}.`, [], {
          data: cmd,
          mutatesState: true,
        });
      }
      const lessonText = lesson(cmd);
      return ok(this.id, intent.kind, lessonText, [lessonText], {
        simpleText: lessonText,
        topic: cmd.kind,
      });
    }

    // unknown — vary concise context-aware responses instead of repeating COACH_HELP
    const lastMove = state.history[state.history.length - 1]?.san;
    const prompts = lastMove
      ? [
          `I didn't quite catch that chess question. Would you like me to explain ${lastMove}, check for threats, or suggest a better move?`,
          `Not sure I understood that one. Try asking "explain last", "what about my knight?", or "any threats?"`,
          `I missed that. You can ask about your previous move (${lastMove}), king safety, or say "give me a hint".`,
        ]
      : [
          `I didn't quite catch that. Try asking for an opening tip, a hint, or say your first move like "e4".`,
          `Not sure I caught that question. You can ask "chess rules", "opening tips", or "give me a hint".`,
          `I missed that one — say a move or ask about the starting position whenever you're ready.`,
        ];
    const fallback = prompts[memorySnapshot.turns.length % prompts.length];
    return ok(this.id, intent.kind, fallback, [], {
      simpleText: fallback,
      spokenText: fallback,
      ok: false,
      error: "UNKNOWN_INTENT",
    });
  },
};

// ---------------------------------------------------------------------------
// 4. Accessibility Assistance Agent
// ---------------------------------------------------------------------------
export const accessibilityAgent: Agent<ChessStateSnapshot, ChessIntent> = {
  id: "accessibility-agent",
  role: "accessibility",
  description: "Provides screen-reader and hands-free board narration, piece locations, and legal moves.",
  supportedIntents: ["assistance"],
  canHandle: (intent) => intent.kind === "assistance",
  async run(request: AgentRequest<ChessStateSnapshot, ChessIntent>) {
    const { state, rawInput, callTool } = request;
    const res = await callTool<{ fen: string; rawQuery: string; myColor: "w" | "b" }, { answer: string }>(
      "query_board",
      { fen: state.fen, rawQuery: rawInput, myColor: state.playerColor }
    );
    if (!res.ok || !res.data) {
      return ok(this.id, "assistance", CONTROL_HELP, [CONTROL_HELP], {
        spokenText: "Please repeat the question, or say help.",
      });
    }
    return ok(this.id, "assistance", res.data.answer, res.groundedFacts, {
      spokenText: res.data.answer,
      simpleText: res.data.answer,
      topic: "board_query",
    });
  },
};
