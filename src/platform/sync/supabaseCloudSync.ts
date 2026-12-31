// Cross-device cloud persistence & sync adapter for Supabase PostgREST.
// Strictly uses the authenticated user's access token (RLS enforced on every row).
// Gracefully degrades to offline queue / local storage if offline or unmigrated.

import type { LearningProfile } from "../../learning/learningProfile";
import type { SavedGameRecord } from "../../gamePersistence";
import type { MemoryEntry } from "../memory/accountMemory";
import type { SupabaseRestAuthClient } from "../auth/supabaseRestClient";
import type { SyncItem } from "./syncEngine";

export interface CloudSyncStatus {
  ok: boolean;
  notMigrated?: boolean;
  message: string;
}

export async function pushLearningProfileToCloud(
  client: SupabaseRestAuthClient,
  userId: string,
  accessToken: string,
  profile: LearningProfile
): Promise<CloudSyncStatus> {
  const lpRes = await client.restRequest("learning_profiles", {
    method: "POST",
    accessToken,
    prefer: "resolution=merge-duplicates,return=minimal",
    body: {
      user_id: userId,
      enabled: profile.enabled,
      schema_version: profile.version,
      opening_habits: profile.openingHabits,
      recurring_weaknesses: profile.recurringWeaknesses,
      missed_opportunities: profile.missedOpportunities,
      verbosity: profile.preferences.verbosity,
    },
  });
  if (!lpRes.ok) {
    return { ok: false, notMigrated: lpRes.notMigrated, message: lpRes.error || "Learning sync failed." };
  }

  await client.restRequest("player_statistics", {
    method: "POST",
    accessToken,
    prefer: "resolution=merge-duplicates,return=minimal",
    body: {
      user_id: userId,
      games_played: profile.gamesPlayed,
      exercises_completed: profile.completedExercises.length,
      total_blunders: profile.commonMistakes.blunder,
      total_mistakes: profile.commonMistakes.mistake,
      total_inaccuracies: profile.commonMistakes.inaccuracy,
    },
  });

  // Upsert completed exercise IDs idempotently
  for (const exerciseId of profile.completedExercises.slice(0, 50)) {
    await client.restRequest("practice_completions?on_conflict=user_id,exercise_id", {
      method: "POST",
      accessToken,
      prefer: "resolution=merge-duplicates,return=minimal",
      body: { user_id: userId, exercise_id: exerciseId },
    });
  }

  return { ok: true, message: "Learning profile synced to Supabase." };
}

export async function pushSavedGameToCloud(
  client: SupabaseRestAuthClient,
  userId: string,
  accessToken: string,
  record: SavedGameRecord
): Promise<CloudSyncStatus> {
  const res = await client.restRequest("games?on_conflict=user_id,client_sync_id", {
    method: "POST",
    accessToken,
    prefer: "resolution=merge-duplicates,return=minimal",
    body: {
      user_id: userId,
      client_sync_id: `active_${record.mode}`,
      mode: record.mode,
      player_color: record.settings.playerColor,
      difficulty: record.settings.difficulty,
      is_ai_mode: record.settings.isAiMode,
      move_count: record.moveCount,
      pgn: record.pgn,
      fen: record.fen,
      status: "in_progress",
    },
  });
  return res.ok
    ? { ok: true, message: "Game synced to Supabase." }
    : { ok: false, notMigrated: res.notMigrated, message: res.error || "Game sync failed." };
}

export async function pushMemoryEntryToCloud(
  client: SupabaseRestAuthClient,
  userId: string,
  accessToken: string,
  entry: Omit<MemoryEntry, "id" | "userId" | "updatedAt">
): Promise<CloudSyncStatus> {
  const res = await client.restRequest("ai_learning_memory", {
    method: "POST",
    accessToken,
    prefer: "return=minimal",
    body: {
      user_id: userId,
      topic: entry.topic.slice(0, 80),
      summary: entry.summary.slice(0, 400),
      source_kind: entry.sourceKind,
    },
  });
  return res.ok
    ? { ok: true, message: "Memory synced." }
    : { ok: false, notMigrated: res.notMigrated, message: res.error || "Memory sync failed." };
}

export async function fetchCloudMemory(
  client: SupabaseRestAuthClient,
  userId: string,
  accessToken: string
): Promise<MemoryEntry[]> {
  const res = await client.restRequest<Array<{ id: string; user_id: string; topic: string; summary: string; source_kind: MemoryEntry["sourceKind"]; updated_at: string }>>(
    `ai_learning_memory?user_id=eq.${encodeURIComponent(userId)}&order=updated_at.desc&limit=25`,
    { accessToken }
  );
  if (!res.ok || !Array.isArray(res.data)) return [];
  return res.data.map((r) => ({
    id: r.id,
    userId: r.user_id,
    topic: r.topic,
    summary: r.summary,
    sourceKind: r.source_kind,
    updatedAt: r.updated_at,
  }));
}

export async function dispatchQueuedSyncItem(
  client: SupabaseRestAuthClient,
  accessToken: string,
  item: SyncItem
): Promise<boolean> {
  if (item.entity === "learning") {
    const r = await pushLearningProfileToCloud(client, item.userId, accessToken, item.payload as unknown as LearningProfile);
    return r.ok;
  }
  if (item.entity === "game") {
    const r = await pushSavedGameToCloud(client, item.userId, accessToken, item.payload as unknown as SavedGameRecord);
    return r.ok;
  }
  if (item.entity === "memory") {
    const r = await pushMemoryEntryToCloud(
      client,
      item.userId,
      accessToken,
      item.payload as unknown as Omit<MemoryEntry, "id" | "userId" | "updatedAt">
    );
    return r.ok;
  }
  return true;
}
