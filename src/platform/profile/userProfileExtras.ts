// Account-scoped extended user profile (avatars, bio, motto, goals) + real Achievements engine.
// Zero fabricated counts: every achievement unlocks strictly from real recorded learning/game history.

import type { LearningProfile } from "../../learning/learningProfile";

export type AvatarId = "king" | "queen" | "rook" | "bishop" | "knight" | "crown" | "compass" | "owl";

export interface AvatarSpec {
  id: AvatarId;
  label: string;
  bg: string;
  accent: string;
  glyph: string;
}

export const CHESS_AVATARS: AvatarSpec[] = [
  { id: "king", label: "Grandmaster King", bg: "#2b2016", accent: "#d4a443", glyph: "♔" },
  { id: "queen", label: "Royal Queen", bg: "#2a1c36", accent: "#c084fc", glyph: "♕" },
  { id: "rook", label: "Fortress Rook", bg: "#1c2a36", accent: "#60a5fa", glyph: "♖" },
  { id: "bishop", label: "Scholar Bishop", bg: "#1a2f2a", accent: "#34d399", glyph: "♗" },
  { id: "knight", label: "Tactical Knight", bg: "#352119", accent: "#fb923c", glyph: "♘" },
  { id: "crown", label: "Burnished Crown", bg: "#2d2415", accent: "#facc15", glyph: "♛" },
  { id: "compass", label: "Explorer", bg: "#182831", accent: "#38bdf8", glyph: "✦" },
  { id: "owl", label: "Night Strategist", bg: "#231e2c", accent: "#e8c37e", glyph: "♞" },
];

export interface UserProfileExtras {
  avatarId: AvatarId;
  bio: string;
  studyGoal: string;
  preferredSide: "w" | "b" | "both";
  updatedAt: string;
}

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  badge: string;
  unlocked: boolean;
  progressText: string;
}

const STORAGE_PREFIX = "vocal-chess.v4.profile-extras";

export function defaultProfileExtras(): UserProfileExtras {
  return {
    avatarId: "knight",
    bio: "",
    studyGoal: "Improve tactical awareness and calm endgame conversion.",
    preferredSide: "both",
    updatedAt: new Date().toISOString(),
  };
}

export function getAvatarSpec(id: string | undefined): AvatarSpec {
  return CHESS_AVATARS.find((a) => a.id === id) ?? CHESS_AVATARS[4];
}

export function loadProfileExtras(userId: string): UserProfileExtras {
  if (typeof window === "undefined") return defaultProfileExtras();
  try {
    const key = `${STORAGE_PREFIX}.${userId || "guest"}`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return defaultProfileExtras();
    const parsed = JSON.parse(raw) as Partial<UserProfileExtras>;
    return {
      avatarId: CHESS_AVATARS.some((a) => a.id === parsed.avatarId)
        ? (parsed.avatarId as AvatarId)
        : "knight",
      bio: typeof parsed.bio === "string" ? parsed.bio.slice(0, 180) : "",
      studyGoal:
        typeof parsed.studyGoal === "string"
          ? parsed.studyGoal.slice(0, 160)
          : defaultProfileExtras().studyGoal,
      preferredSide:
        parsed.preferredSide === "w" || parsed.preferredSide === "b" || parsed.preferredSide === "both"
          ? parsed.preferredSide
          : "both",
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return defaultProfileExtras();
  }
}

export function saveProfileExtras(userId: string, next: UserProfileExtras): UserProfileExtras {
  const clean: UserProfileExtras = {
    ...next,
    bio: next.bio.slice(0, 180),
    studyGoal: next.studyGoal.slice(0, 160),
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}.${userId || "guest"}`, JSON.stringify(clean));
    } catch {}
  }
  return clean;
}

/** Computes real achievements exclusively from recorded LearningProfile & memory counts. */
export function computeAchievements(
  profile: LearningProfile,
  memoryCount: number
): AchievementItem[] {
  const games = profile.gamesPlayed;
  const solved = profile.completedExercises.length;
  const openings = Object.keys(profile.openingHabits || {}).length;

  return [
    {
      id: "first-analysis",
      title: "First Review",
      description: "Complete and analyze your first chess game.",
      badge: "♙",
      unlocked: games >= 1,
      progressText: `${Math.min(games, 1)} / 1 game`,
    },
    {
      id: "five-games",
      title: "Dedicated Student",
      description: "Analyze 5 recorded games to build trend data.",
      badge: "♖",
      unlocked: games >= 5,
      progressText: `${Math.min(games, 5)} / 5 games`,
    },
    {
      id: "first-puzzle",
      title: "Tactical Spark",
      description: "Solve your first guided practice exercise.",
      badge: "♘",
      unlocked: solved >= 1,
      progressText: `${Math.min(solved, 1)} / 1 drill`,
    },
    {
      id: "five-puzzles",
      title: "Pattern Finder",
      description: "Solve 5 practice exercises.",
      badge: "♗",
      unlocked: solved >= 5,
      progressText: `${Math.min(solved, 5)} / 5 drills`,
    },
    {
      id: "opening-explorer",
      title: "Opening Explorer",
      description: "Explore 3 distinct opening first moves in analyzed games.",
      badge: "♕",
      unlocked: openings >= 3,
      progressText: `${Math.min(openings, 3)} / 3 openings`,
    },
    {
      id: "ai-memory",
      title: "Reflective Thinker",
      description: "Build at least 3 AI learning memory entries.",
      badge: "♔",
      unlocked: memoryCount >= 3,
      progressText: `${Math.min(memoryCount, 3)} / 3 notes`,
    },
  ];
}
