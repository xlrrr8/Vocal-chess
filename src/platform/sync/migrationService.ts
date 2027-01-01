// Safe, idempotent Guest-to-Registered-User data migration service.
// Zero duplicate inflation; never invents user statistics or games.

import type { LearningProfile } from "../../learning/learningProfile";
import { LEARNING_STORAGE_KEY, loadLearningProfile, createEmptyLearningProfile } from "../../learning/learningProfile";
import type { SavedGameRecord } from "../../gamePersistence";
import { STORAGE_KEY as SAVED_GAME_KEY, loadSavedGame } from "../../gamePersistence";

export interface AccountDataBundle {
  userId: string;
  learningProfile: LearningProfile;
  savedGame: SavedGameRecord | null;
  migratedAt: string;
}

export interface MigrationResult {
  migrated: boolean;
  gamesMigrated: number;
  exercisesMerged: number;
  mistakesMerged: number;
  reason?: string;
}

function accountKey(userId: string): string {
  return `vocal-chess.v3.account.${userId}.data`;
}

function getSafeStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadAccountData(
  userId: string,
  storage: Storage | null = getSafeStorage()
): AccountDataBundle | null {
  if (!storage || !userId) return null;
  try {
    const raw = storage.getItem(accountKey(userId));
    return raw ? (JSON.parse(raw) as AccountDataBundle) : null;
  } catch {
    return null;
  }
}

export function saveAccountData(
  bundle: AccountDataBundle,
  storage: Storage | null = getSafeStorage()
): void {
  if (!storage || !bundle.userId) return;
  try {
    storage.setItem(accountKey(bundle.userId), JSON.stringify(bundle));
  } catch {
    // Ignore quota errors.
  }
}

/**
 * Pure merge helper: idempotently merges guest learning history into an account profile
 * without double-counting completed exercises or saved mistake examples.
 */
export function mergeLearningProfiles(
  existing: LearningProfile,
  guest: LearningProfile
): { merged: LearningProfile; exercisesAdded: number; mistakesAdded: number } {
  const existingExercises = new Set(existing.completedExercises);
  let exercisesAdded = 0;
  for (const id of guest.completedExercises) {
    if (!existingExercises.has(id)) {
      existingExercises.add(id);
      exercisesAdded++;
    }
  }

  const existingMistakeIds = new Set(existing.savedMistakes.map((m) => m.id));
  const mergedMistakes = [...existing.savedMistakes];
  let mistakesAdded = 0;
  for (const ex of guest.savedMistakes) {
    if (!existingMistakeIds.has(ex.id)) {
      existingMistakeIds.add(ex.id);
      mergedMistakes.push(ex);
      mistakesAdded++;
    }
  }

  const openingHabits: Record<string, number> = { ...existing.openingHabits };
  const recurringWeaknesses: Record<string, number> = { ...existing.recurringWeaknesses };
  for (const [k, v] of Object.entries(guest.openingHabits)) {
    openingHabits[k] = Math.max(openingHabits[k] || 0, v);
  }
  for (const [k, v] of Object.entries(guest.recurringWeaknesses)) {
    recurringWeaknesses[k] = Math.max(recurringWeaknesses[k] || 0, v);
  }

  return {
    merged: {
      ...existing,
      gamesPlayed: Math.max(existing.gamesPlayed, guest.gamesPlayed),
      commonMistakes: {
        blunder: Math.max(existing.commonMistakes.blunder, guest.commonMistakes.blunder),
        mistake: Math.max(existing.commonMistakes.mistake, guest.commonMistakes.mistake),
        inaccuracy: Math.max(existing.commonMistakes.inaccuracy, guest.commonMistakes.inaccuracy),
      },
      openingHabits,
      recurringWeaknesses,
      missedOpportunities: Math.max(existing.missedOpportunities, guest.missedOpportunities),
      savedMistakes: mergedMistakes.slice(0, 30),
      completedExercises: Array.from(existingExercises),
      updatedAt: new Date().toISOString(),
    },
    exercisesAdded,
    mistakesAdded,
  };
}

export function hasPendingGuestData(storage: Storage | null = getSafeStorage()): boolean {
  if (!storage) return false;
  const saved = loadSavedGame(storage);
  const learning = loadLearningProfile(storage);
  return Boolean(
    (saved && saved.moveCount > 0) ||
      learning.gamesPlayed > 0 ||
      learning.completedExercises.length > 0 ||
      learning.savedMistakes.length > 0
  );
}

export function migrateGuestDataToAccount(
  userId: string,
  options: { clearGuestAfter?: boolean } = {},
  storage: Storage | null = getSafeStorage()
): MigrationResult {
  if (!storage || !userId) {
    return { migrated: false, gamesMigrated: 0, exercisesMerged: 0, mistakesMerged: 0, reason: "Storage unavailable" };
  }
  const guestGame = loadSavedGame(storage);
  const guestLearning = loadLearningProfile(storage);
  const hasGuest =
    (guestGame && guestGame.moveCount > 0) ||
    guestLearning.gamesPlayed > 0 ||
    guestLearning.completedExercises.length > 0 ||
    guestLearning.savedMistakes.length > 0;

  if (!hasGuest) {
    return { migrated: false, gamesMigrated: 0, exercisesMerged: 0, mistakesMerged: 0, reason: "No guest data to migrate" };
  }

  const existing = loadAccountData(userId, storage);
  const { merged, exercisesAdded, mistakesAdded } = mergeLearningProfiles(
    existing?.learningProfile ?? guestLearning,
    guestLearning
  );

  const chosenGame =
    !existing?.savedGame
      ? guestGame
      : guestGame && guestGame.updatedAt > existing.savedGame.updatedAt
      ? guestGame
      : existing.savedGame;

  saveAccountData(
    {
      userId,
      learningProfile: merged,
      savedGame: chosenGame,
      migratedAt: new Date().toISOString(),
    },
    storage
  );

  if (options.clearGuestAfter) {
    storage.removeItem(SAVED_GAME_KEY);
    storage.removeItem(LEARNING_STORAGE_KEY);
  }

  return {
    migrated: true,
    gamesMigrated: guestGame && guestGame.moveCount > 0 ? 1 : 0,
    exercisesMerged: exercisesAdded,
    mistakesMerged: mistakesAdded,
  };
}

/** Redirect only the two workspace records into the existing account bundle.
 * Never implicitly read guest data for an authenticated account. Guest migration
 * stays explicit and old account bundles remain readable. */
export function workspaceStorage(
  userId: string | null,
  storage: Storage | null = getSafeStorage()
): Storage | null {
  if (!userId || !storage) return storage;
  const keys = [LEARNING_STORAGE_KEY, SAVED_GAME_KEY];
  const read = () => loadAccountData(userId, storage);
  const write = (key: string, raw: string | null) => {
    if (!keys.includes(key)) return;
    const current = read();
    const bundle: AccountDataBundle = {
      userId,
      learningProfile: current?.learningProfile ?? createEmptyLearningProfile(),
      savedGame: current?.savedGame ?? null,
      migratedAt: current?.migratedAt ?? new Date().toISOString(),
    };
    if (key === LEARNING_STORAGE_KEY) bundle.learningProfile = raw ? JSON.parse(raw) : createEmptyLearningProfile();
    else bundle.savedGame = raw ? JSON.parse(raw) : null;
    // Let actual storage errors reach the existing saveGame/saveLearningProfile handlers.
    storage.setItem(accountKey(userId), JSON.stringify(bundle));
  };
  const adapter: Storage = {
    get length() { return keys.filter(k => adapter.getItem(k) !== null).length; },
    key(index) { return keys.filter(k => adapter.getItem(k) !== null)[index] ?? null; },
    getItem(key) {
      const bundle = read();
      const value = key === LEARNING_STORAGE_KEY ? bundle?.learningProfile : key === SAVED_GAME_KEY ? bundle?.savedGame : null;
      return value == null ? null : JSON.stringify(value);
    },
    setItem(key, value) { write(key, value); },
    removeItem(key) { write(key, null); },
    clear() { storage.removeItem(accountKey(userId)); },
  };
  return adapter;
}
