// Offline-first synchronization queue with reconnect flush & bounded retries.
// Zero external dependencies; reusable across learning apps.

export interface SyncItem {
  id: string;
  userId: string;
  entity: "profile" | "preferences" | "game" | "learning" | "memory";
  payload: Record<string, unknown>;
  updatedAt: string;
  attempts: number;
}

const SYNC_QUEUE_KEY = "vocal-chess.v3.sync-queue";
const MAX_QUEUE_SIZE = 100;
const MAX_RETRIES = 3;

function getSafeStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadSyncQueue(storage: Storage | null = getSafeStorage()): SyncItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(SYNC_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSyncQueue(items: SyncItem[], storage: Storage | null): void {
  if (!storage) return;
  try {
    storage.setItem(SYNC_QUEUE_KEY, JSON.stringify(items.slice(-MAX_QUEUE_SIZE)));
  } catch {
    // Ignore quota errors.
  }
}

export function enqueueSyncItem(
  item: Omit<SyncItem, "attempts">,
  storage: Storage | null = getSafeStorage()
): SyncItem[] {
  const queue = loadSyncQueue(storage).filter((q) => q.id !== item.id);
  queue.push({ ...item, attempts: 0 });
  saveSyncQueue(queue, storage);
  return queue;
}

export async function flushSyncQueue(
  handler: (item: SyncItem) => Promise<boolean>,
  storage: Storage | null = getSafeStorage(),
  expectedUserId?: string
): Promise<{ synced: number; remaining: number; dropped: number }> {
  const queue = loadSyncQueue(storage);
  if (!queue.length) return { synced: 0, remaining: 0, dropped: 0 };

  const remaining: SyncItem[] = [];
  let synced = 0;
  let dropped = 0;

  for (const item of queue) {
    // Strict owner isolation: never flush another user's queued updates!
    if (expectedUserId && item.userId !== expectedUserId) {
      remaining.push(item);
      continue;
    }
    try {
      const ok = await handler(item);
      if (ok) {
        synced++;
      } else if (item.attempts + 1 < MAX_RETRIES) {
        remaining.push({ ...item, attempts: item.attempts + 1 });
      } else {
        dropped++;
      }
    } catch {
      if (item.attempts + 1 < MAX_RETRIES) {
        remaining.push({ ...item, attempts: item.attempts + 1 });
      } else {
        dropped++;
      }
    }
  }

  saveSyncQueue(remaining, storage);
  return { synced, remaining: remaining.length, dropped };
}

export function clearSyncQueueForUser(
  userId: string,
  storage: Storage | null = getSafeStorage()
): void {
  if (!storage || !userId) return;
  const filtered = loadSyncQueue(storage).filter((q) => q.userId !== userId);
  saveSyncQueue(filtered, storage);
}
