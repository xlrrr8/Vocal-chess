// Privacy-minimized operational telemetry & error monitor for the Admin Console.
// Never records emails, passwords, tokens, raw PGNs, or sensitive user content.

export interface TelemetryEvent {
  id: string;
  eventType: string;
  severity: "info" | "warn" | "error";
  summary: string;
  createdAt: string;
}

export interface UsageCounters {
  pageViews: number;
  gamesStarted: number;
  exercisesCompleted: number;
  authEvents: number;
  errorsRecorded: number;
}

const EVENTS_KEY = "vocal-chess.v3.telemetry.events";
const COUNTERS_KEY = "vocal-chess.v3.telemetry.counters";
const MAX_EVENTS = 50;

function getSafeStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function emptyCounters(): UsageCounters {
  return {
    pageViews: 0,
    gamesStarted: 0,
    exercisesCompleted: 0,
    authEvents: 0,
    errorsRecorded: 0,
  };
}

export function loadCounters(storage: Storage | null = getSafeStorage()): UsageCounters {
  if (!storage) return emptyCounters();
  try {
    const raw = storage.getItem(COUNTERS_KEY);
    return raw ? { ...emptyCounters(), ...(JSON.parse(raw) as Partial<UsageCounters>) } : emptyCounters();
  } catch {
    return emptyCounters();
  }
}

export function loadTelemetryEvents(storage: Storage | null = getSafeStorage()): TelemetryEvent[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(EVENTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordTelemetryEvent(
  eventType: string,
  severity: TelemetryEvent["severity"],
  summary: string,
  storage: Storage | null = getSafeStorage()
): void {
  if (!storage) return;
  const safeSummary = summary
    .replace(/\bgsk_[A-Za-z0-9_-]{8,}/g, "[redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted]")
    .slice(0, 200);

  const events: TelemetryEvent[] = [
    {
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      eventType: eventType.slice(0, 50),
      severity,
      summary: safeSummary,
      createdAt: new Date().toISOString(),
    },
    ...loadTelemetryEvents(storage),
  ].slice(0, MAX_EVENTS);

  const counters = loadCounters(storage);
  if (eventType === "page_view") counters.pageViews++;
  else if (eventType === "game_started") counters.gamesStarted++;
  else if (eventType === "exercise_completed") counters.exercisesCompleted++;
  else if (eventType.startsWith("auth_")) counters.authEvents++;
  if (severity === "error") counters.errorsRecorded++;

  try {
    storage.setItem(EVENTS_KEY, JSON.stringify(events));
    storage.setItem(COUNTERS_KEY, JSON.stringify(counters));
  } catch {
    // Ignore storage errors.
  }
}

export function clearTelemetry(storage: Storage | null = getSafeStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(EVENTS_KEY);
    storage.removeItem(COUNTERS_KEY);
  } catch {
    // Ignore.
  }
}
