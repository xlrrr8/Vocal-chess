// Personalized practice exercise generator.
// Builds verified exercises from:
//   1. Curated tactical positions (mate, fork, pin, hanging piece)
//   2. Principled opening practice
//   3. Actual user mistakes saved locally in LearningProfile
// Validates legality via chess.js and supports progressive hints + Stockfish verification.

import { Chess } from "chess.js";
import type { EngineProvider } from "../engine/types";
import type { LearningProfile } from "./learningProfile";

export type ExerciseCategory = "tactical" | "opening" | "mistake_revision";

export interface PracticeExercise {
  id: string;
  category: ExerciseCategory;
  title: string;
  fen: string;
  sideToMove: "w" | "b";
  prompt: string;
  solutionSan: string;
  motif: string;
  hints: [string, string, string];
  explanation: string;
  sourceLabel: string;
}

const CURATED_EXERCISES: PracticeExercise[] = [
  {
    id: "tactic-fools-mate",
    category: "tactical",
    title: "Find Checkmate in One",
    fen: "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2",
    sideToMove: "b",
    prompt: "Black to move: spot the forced checkmate in one.",
    solutionSan: "Qh4#",
    motif: "mate_in_one",
    hints: [
      "Look at the weak diagonal leading directly to White's king on e1.",
      "Move your queen to an attacking diagonal square.",
      "Play Qh4# for immediate checkmate.",
    ],
    explanation: "White weakened the e1-h4 diagonal with f3 and g4; Qh4# delivers checkmate because no piece can block or capture.",
    sourceLabel: "Verified Tactical Library",
  },
  {
    id: "tactic-hanging-queen",
    category: "tactical",
    title: "Capture the Undefended Queen",
    fen: "4k3/8/8/3q4/8/4N3/8/4K3 w - - 0 1",
    sideToMove: "w",
    prompt: "White to move: win decisive material right now.",
    solutionSan: "Nxd5",
    motif: "hanging_piece",
    hints: [
      "Check which Black piece is undefended and within striking range.",
      "Your knight on e3 can jump to capture a high-value target.",
      "Play Nxd5 to win Black's undefended queen.",
    ],
    explanation: "Black's queen on d5 is completely undefended and attacked by the White knight on e3. Nxd5 captures it safely.",
    sourceLabel: "Verified Tactical Library",
  },
  {
    id: "tactic-knight-fork",
    category: "tactical",
    title: "Royal Knight Fork",
    fen: "r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1",
    sideToMove: "w",
    prompt: "White to move: fork the Black king and rook.",
    solutionSan: "Nc7+",
    motif: "fork",
    hints: [
      "Look for a square where your knight attacks two targets at once.",
      "Move the knight from d5 closer to the back rank.",
      "Play Nc7+ to fork the king on e8 and the rook on a8.",
    ],
    explanation: "Nc7+ gives check while simultaneously attacking the undefended rook on a8, winning the rook on the next turn.",
    sourceLabel: "Verified Tactical Library",
  },
  {
    id: "opening-center-control",
    category: "opening",
    title: "Opening Principle: Claim the Center",
    fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
    sideToMove: "w",
    prompt: "White to move: open the game by fighting for central space and freeing your bishop and queen.",
    solutionSan: "e4",
    motif: "opening_principle",
    hints: [
      "In the opening, aim to occupy central squares with pawns.",
      "Move the pawn directly in front of your king.",
      "Play e4 to control d5 and f5 while opening diagonals.",
    ],
    explanation: "e4 stakes a claim in the center, opens paths for the light-squared bishop and queen, and prepares rapid development.",
    sourceLabel: "Verified Opening Library",
  },
];

export function isExerciseLegallyValid(exercise: PracticeExercise): boolean {
  try {
    const g = new Chess(exercise.fen);
    if (g.turn() !== exercise.sideToMove) return false;
    const move = g.move(exercise.solutionSan);
    return Boolean(move);
  } catch {
    return false;
  }
}

export function buildPracticeExercises(profile: LearningProfile): PracticeExercise[] {
  const fromMistakes: PracticeExercise[] = [];

  for (const mistake of [...profile.savedMistakes].reverse()) {
    const candidate: PracticeExercise = {
      id: `rev-${mistake.id}`,
      category: "mistake_revision",
      title: `Revise Your ${mistake.classification === "blunder" ? "Blunder" : "Mistake"}`,
      fen: mistake.beforeFen,
      sideToMove: mistake.beforeFen.split(" ")[1] === "b" ? "b" : "w",
      prompt: `Previously you played ${mistake.playedSan} (lost ${mistake.centipawnLoss} cp). Find the stronger move.`,
      solutionSan: mistake.bestMoveSan,
      motif: mistake.classification,
      hints: [
        "Before moving, check hanging pieces, checks, and captures.",
        `Compare alternatives to ${mistake.playedSan}.`,
        `The stronger engine-verified move here was ${mistake.bestMoveSan}.`,
      ],
      explanation: `In this position from your game, ${mistake.playedSan} lost ${mistake.centipawnLoss} centipawns compared to ${mistake.bestMoveSan}.`,
      sourceLabel: "Your Recorded Game",
    };
    if (isExerciseLegallyValid(candidate)) {
      fromMistakes.push(candidate);
    }
  }

  return [...fromMistakes, ...CURATED_EXERCISES.filter(isExerciseLegallyValid)];
}

export function selectNextExercise(
  profile: LearningProfile,
  category?: ExerciseCategory
): PracticeExercise | null {
  const all = buildPracticeExercises(profile).filter((ex) =>
    category ? ex.category === category : true
  );
  if (!all.length) return null;
  const unsolved = all.find((ex) => !profile.completedExercises.includes(ex.id));
  return unsolved ?? all[0];
}

export async function verifyExerciseWithEngine(
  exercise: PracticeExercise,
  engine: EngineProvider
): Promise<{ valid: boolean; engineBestSan: string | null }> {
  if (!isExerciseLegallyValid(exercise)) {
    return { valid: false, engineBestSan: null };
  }
  const res = await engine.evaluate({
    fen: exercise.fen,
    depth: engine.kind === "stockfish-wasm" ? 8 : 3,
    budgetMs: 600,
    skillLevel: 20,
  });
  if (!res.bestMove) return { valid: false, engineBestSan: null };

  const g = new Chess(exercise.fen);
  const move = g.move({
    from: res.bestMove.slice(0, 2),
    to: res.bestMove.slice(2, 4),
    ...(res.bestMove.length >= 5 ? { promotion: res.bestMove[4] } : {}),
  });
  const engineSan = move ? move.san : null;
  const clean = (s: string) => s.replace(/[+#!?]+$/g, "");
  return {
    valid: engineSan !== null && clean(engineSan) === clean(exercise.solutionSan),
    engineBestSan: engineSan,
  };
}

export function checkExerciseAnswer(
  exercise: PracticeExercise,
  userAnswerSan: string
): boolean {
  const clean = (s: string) => s.trim().toLowerCase().replace(/[+#!?.\s]+/g, "");
  try {
    const g = new Chess(exercise.fen);
    const legal = g.moves({ verbose: true });
    const expectedMove = legal.find(
      (m) => clean(m.san) === clean(exercise.solutionSan)
    );
    if (!expectedMove) return false;
    const normalizedInput = clean(userAnswerSan);
    const expectedUci = (expectedMove.from + expectedMove.to + (expectedMove.promotion || "")).toLowerCase();
    return (
      normalizedInput === clean(expectedMove.san) ||
      normalizedInput === expectedUci
    );
  } catch {
    return false;
  }
}
