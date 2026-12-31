// Versioned, local-first Personalized Learning Profile (zero PII, zero invented data).
// Users can inspect, reset, or disable learning history at any time.

import type { EngineDifficulty, GameAnalysisResult } from "../engine/types";
import type { GameMode } from "../gameModes";

export const LEARNING_STORAGE_KEY = "vocal-chess.learning-profile.v1";
export const LEARNING_PROFILE_VERSION = 1;

export interface MistakeExample {
  id: string;
  beforeFen: string;
  playedSan: string;
  bestMoveSan: string;
  centipawnLoss: number;
  classification: "inaccuracy" | "mistake" | "blunder";
  recordedAt: string;
}

export interface LearningProfile {
  version: number;
  enabled: boolean;
  gamesPlayed: number;
  commonMistakes: {
    blunder: number;
    mistake: number;
    inaccuracy: number;
  };
  recurringWeaknesses: Record<string, number>;
  openingHabits: Record<string, number>;
  missedOpportunities: number;
  savedMistakes: MistakeExample[];
  completedExercises: string[];
  preferences: {
    coachingDifficulty: EngineDifficulty;
    preferredMode: GameMode | null;
    verbosity: "simple" | "normal" | "concise";
  };
  updatedAt: string;
}

export function createEmptyLearningProfile(): LearningProfile {
  return {
    version: LEARNING_PROFILE_VERSION,
    enabled: true,
    gamesPlayed: 0,
    commonMistakes: {
      blunder: 0,
      mistake: 0,
      inaccuracy: 0,
    },
    recurringWeaknesses: {},
    openingHabits: {},
    missedOpportunities: 0,
    savedMistakes: [],
    completedExercises: [],
    preferences: {
      coachingDifficulty: "easy",
      preferredMode: null,
      verbosity: "normal",
    },
    updatedAt: new Date().toISOString(),
  };
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage blocked.
  }
  return null;
}

export function loadLearningProfile(
  storage: Storage | null = getSafeStorage()
): LearningProfile {
  if (!storage) return createEmptyLearningProfile();
  try {
    const raw = storage.getItem(LEARNING_STORAGE_KEY);
    if (!raw) return createEmptyLearningProfile();
    const obj = JSON.parse(raw) as Partial<LearningProfile>;
    if (!obj || obj.version !== LEARNING_PROFILE_VERSION) {
      return createEmptyLearningProfile();
    }
    const base = createEmptyLearningProfile();
    return {
      ...base,
      enabled: obj.enabled !== false,
      gamesPlayed: typeof obj.gamesPlayed === "number" && obj.gamesPlayed >= 0 ? obj.gamesPlayed : 0,
      commonMistakes: {
        blunder: Number(obj.commonMistakes?.blunder) || 0,
        mistake: Number(obj.commonMistakes?.mistake) || 0,
        inaccuracy: Number(obj.commonMistakes?.inaccuracy) || 0,
      },
      recurringWeaknesses:
        obj.recurringWeaknesses && typeof obj.recurringWeaknesses === "object"
          ? { ...obj.recurringWeaknesses }
          : {},
      openingHabits:
        obj.openingHabits && typeof obj.openingHabits === "object"
          ? { ...obj.openingHabits }
          : {},
      missedOpportunities: Number(obj.missedOpportunities) || 0,
      savedMistakes: Array.isArray(obj.savedMistakes) ? obj.savedMistakes.slice(-15) : [],
      completedExercises: Array.isArray(obj.completedExercises)
        ? Array.from(new Set(obj.completedExercises.filter((id) => typeof id === "string")))
        : [],
      preferences: {
        coachingDifficulty:
          obj.preferences?.coachingDifficulty === "medium" ||
          obj.preferences?.coachingDifficulty === "hard" ||
          obj.preferences?.coachingDifficulty === "expert"
            ? obj.preferences.coachingDifficulty
            : "easy",
        preferredMode: obj.preferences?.preferredMode ?? null,
        verbosity:
          obj.preferences?.verbosity === "simple" ||
          obj.preferences?.verbosity === "concise"
            ? obj.preferences.verbosity
            : "normal",
      },
      updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : base.updatedAt,
    };
  } catch {
    return createEmptyLearningProfile();
  }
}

export function saveLearningProfile(
  profile: LearningProfile,
  storage: Storage | null = getSafeStorage()
): boolean {
  if (!storage) return false;
  try {
    const next: LearningProfile = {
      ...profile,
      updatedAt: new Date().toISOString(),
    };
    storage.setItem(LEARNING_STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

export function resetLearningProfile(
  storage: Storage | null = getSafeStorage()
): LearningProfile {
  const empty = createEmptyLearningProfile();
  try {
    storage?.removeItem(LEARNING_STORAGE_KEY);
  } catch {
    // Ignore.
  }
  return empty;
}

export function recordGamePlayed(
  profile: LearningProfile,
  params: {
    mode: GameMode;
    difficulty: EngineDifficulty;
    playerFirstMoveSan?: string;
    analysis?: GameAnalysisResult;
    playerColor: "w" | "b";
    mistakePositions?: Array<{
      beforeFen: string;
      playedSan: string;
      bestMoveSan: string;
      centipawnLoss: number;
      classification: "inaccuracy" | "mistake" | "blunder";
      weaknessTag?: string;
    }>;
  }
): LearningProfile {
  if (!profile.enabled) return profile;

  const openingHabits = { ...profile.openingHabits };
  if (params.playerFirstMoveSan) {
    openingHabits[params.playerFirstMoveSan] =
      (openingHabits[params.playerFirstMoveSan] || 0) + 1;
  }

  const commonMistakes = { ...profile.commonMistakes };
  const recurringWeaknesses = { ...profile.recurringWeaknesses };
  let missedOpportunities = profile.missedOpportunities;

  if (params.analysis) {
    const counts =
      params.playerColor === "w"
        ? params.analysis.whiteCounts
        : params.analysis.blackCounts;
    commonMistakes.blunder += counts.blunder;
    commonMistakes.mistake += counts.mistake;
    commonMistakes.inaccuracy += counts.inaccuracy;
    missedOpportunities += counts.blunder + counts.mistake;
  }

  const savedMistakes = [...profile.savedMistakes];
  if (params.mistakePositions?.length) {
    for (const m of params.mistakePositions) {
      if (m.weaknessTag) {
        recurringWeaknesses[m.weaknessTag] =
          (recurringWeaknesses[m.weaknessTag] || 0) + 1;
      }
      savedMistakes.push({
        id: `mistake-${Date.now()}-${savedMistakes.length}`,
        beforeFen: m.beforeFen,
        playedSan: m.playedSan,
        bestMoveSan: m.bestMoveSan,
        centipawnLoss: m.centipawnLoss,
        classification: m.classification,
        recordedAt: new Date().toISOString(),
      });
    }
  }

  return {
    ...profile,
    gamesPlayed: profile.gamesPlayed + 1,
    commonMistakes,
    recurringWeaknesses,
    openingHabits,
    missedOpportunities,
    savedMistakes: savedMistakes.slice(-15),
    preferences: {
      ...profile.preferences,
      coachingDifficulty: params.difficulty,
      preferredMode: params.mode,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function recordExerciseCompleted(
  profile: LearningProfile,
  exerciseId: string
): LearningProfile {
  if (!profile.enabled) return profile;
  if (profile.completedExercises.includes(exerciseId)) return profile;
  return {
    ...profile,
    completedExercises: [...profile.completedExercises, exerciseId],
    updatedAt: new Date().toISOString(),
  };
}

export function summarizeLearningProfile(profile: LearningProfile): string {
  if (!profile.enabled) {
    return "Learning history tracking is currently disabled.";
  }
  if (profile.gamesPlayed === 0 && profile.completedExercises.length === 0) {
    return "No recorded games or completed exercises yet. Play a game or solve a puzzle to build your local profile.";
  }
  const topOpening = Object.entries(profile.openingHabits).sort((a, b) => b[1] - a[1])[0];
  const openingPart = topOpening ? ` Favorite opening move: ${topOpening[0]} (${topOpening[1]}x).` : "";
  return `Games tracked: ${profile.gamesPlayed}. Exercises solved: ${profile.completedExercises.length}. Blunders: ${profile.commonMistakes.blunder}, Mistakes: ${profile.commonMistakes.mistake}.${openingPart}`;
}
