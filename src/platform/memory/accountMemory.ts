// Account-scoped cross-session AI Learning Memory (zero PII, minimized facts).
// Feeds grounded historical facts into coaching-agent across sessions.

export interface MemoryEntry {
  id: string;
  userId: string;
  topic: string;
  summary: string;
  sourceKind: "game_analysis" | "practice" | "coaching_session" | "user_goal";
  updatedAt: string;
}

const MAX_ENTRIES = 25;

function memoryKey(userId: string): string {
  return `vocal-chess.v3.memory.${userId}`;
}

function getSafeStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadAccountMemory(
  userId: string,
  storage: Storage | null = getSafeStorage()
): MemoryEntry[] {
  if (!storage || !userId) return [];
  try {
    const raw = storage.getItem(memoryKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordAccountMemory(
  userId: string,
  entry: Omit<MemoryEntry, "id" | "userId" | "updatedAt">,
  storage: Storage | null = getSafeStorage()
): MemoryEntry[] {
  if (!storage || !userId) return [];
  const cleanTopic = entry.topic.trim().slice(0, 80);
  const cleanSummary = entry.summary.trim().slice(0, 300);
  if (!cleanTopic || !cleanSummary) return loadAccountMemory(userId, storage);

  const existing = loadAccountMemory(userId, storage).filter(
    (e) => !(e.topic === cleanTopic && e.summary === cleanSummary)
  );
  const next: MemoryEntry[] = [
    {
      id: `mem_${Date.now()}`,
      userId,
      topic: cleanTopic,
      summary: cleanSummary,
      sourceKind: entry.sourceKind,
      updatedAt: new Date().toISOString(),
    },
    ...existing,
  ].slice(0, MAX_ENTRIES);

  try {
    storage.setItem(memoryKey(userId), JSON.stringify(next));
  } catch {
    // Ignore storage errors.
  }
  return next;
}

export function clearAccountMemory(
  userId: string,
  storage: Storage | null = getSafeStorage()
): void {
  if (!storage || !userId) return;
  try {
    storage.removeItem(memoryKey(userId));
  } catch {
    // Ignore.
  }
}

export function summarizeMemoryForAgent(entries: MemoryEntry[], maxItems = 4): string[] {
  return entries.slice(0, maxItems).map((e) => `${e.topic}: ${e.summary}`);
}
