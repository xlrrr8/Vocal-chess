// Versioned, reusable UI, Board, and Voice Preferences store.
// Domain-agnostic pattern reusable in the AI Learning & Career Ecosystem.

export type UiTheme = "dark" | "light" | "system";

export type BoardThemeId =
  | "classic-green"
  | "royal-wood"
  | "ocean-blue"
  | "midnight"
  | "marble"
  | "royal-purple"
  | "high-contrast";

export type PieceStyleId =
  | "classic-staunton"
  | "minimalist"
  | "wooden"
  | "royal"
  | "medieval"
  | "modern"
  | "accessible";

export type BoardSize = "compact" | "standard" | "large";
export type BoardViewMode = "2d" | "3d";
export type CameraPresetPref = "classic" | "top-down" | "low-angle" | "broadcast";
export type GraphicsQualityPref = "auto" | "high" | "balanced" | "lite";

export type NarrationAccent = "auto" | "en-IN" | "en-US" | "en-GB";
export type NarrationVerbosity = "brief" | "conversational" | "detailed";

export interface NarrationAnnouncements {
  moves: boolean;
  captures: boolean;
  checks: boolean;
  gameResults: boolean;
  hints: boolean;
  navigation: boolean;
}

export interface VoiceNarrationPrefs {
  enabled: boolean;
  voiceURI: string; // "" = auto-select best natural voice
  accent: NarrationAccent;
  rate: number; // 0.7 to 1.4
  pitch: number; // 0.8 to 1.2
  volume: number; // 0.0 to 1.0
  verbosity: NarrationVerbosity;
  announcements: NarrationAnnouncements;
}

export interface AppearancePrefs {
  uiTheme: UiTheme;
  ambientBackground?: boolean; // Absent in older saved preferences; defaults to on.
  boardTheme: BoardThemeId;
  pieceStyle: PieceStyleId;
  boardSize: BoardSize;
  showCoordinates: boolean;
  legalHighlights: boolean;
  lastMoveHighlight: boolean;
  animations: boolean;
  soundEffects: boolean;
  boardViewMode: BoardViewMode;
  cameraPreset: CameraPresetPref;
  graphicsQuality: GraphicsQualityPref;
}

export type AiModePref = "offline" | "hybrid";

export interface UserPreferences {
  version: 1;
  aiMode: AiModePref;
  appearance: AppearancePrefs;
  narration: VoiceNarrationPrefs;
  updatedAt: string;
}

export const PREFERENCES_STORAGE_KEY = "vocal-chess.v31.preferences";

const VALID_UI_THEMES = new Set<UiTheme>(["dark", "light", "system"]);
const VALID_BOARD_THEMES = new Set<BoardThemeId>([
  "classic-green", "royal-wood", "ocean-blue", "midnight", "marble", "royal-purple", "high-contrast",
]);
const VALID_PIECE_STYLES = new Set<PieceStyleId>([
  "classic-staunton", "minimalist", "wooden", "royal", "medieval", "modern", "accessible",
]);
const VALID_BOARD_SIZES = new Set<BoardSize>(["compact", "standard", "large"]);
const VALID_VIEW_MODES = new Set<BoardViewMode>(["2d", "3d"]);
const VALID_CAMERA_PRESETS = new Set<CameraPresetPref>(["classic", "top-down", "low-angle", "broadcast"]);
const VALID_QUALITY = new Set<GraphicsQualityPref>(["auto", "high", "balanced", "lite"]);
const VALID_ACCENTS = new Set<NarrationAccent>(["auto", "en-IN", "en-US", "en-GB"]);
const VALID_VERBOSITY = new Set<NarrationVerbosity>(["brief", "conversational", "detailed"]);

export function createDefaultPreferences(): UserPreferences {
  return {
    version: 1,
    aiMode: "offline",
    appearance: {
      uiTheme: "dark",
      ambientBackground: true,
      boardTheme: "royal-wood",
      pieceStyle: "classic-staunton",
      boardSize: "standard",
      showCoordinates: true,
      legalHighlights: true,
      lastMoveHighlight: true,
      animations: true,
      soundEffects: true,
      boardViewMode: "2d",
      cameraPreset: "classic",
      graphicsQuality: "auto",
    },
    narration: {
      enabled: true,
      voiceURI: "",
      accent: "en-IN",
      rate: 0.96,
      pitch: 1.0,
      volume: 1.0,
      verbosity: "conversational",
      announcements: {
        moves: true,
        captures: true,
        checks: true,
        gameResults: true,
        hints: true,
        navigation: true,
      },
    },
    updatedAt: new Date().toISOString(),
  };
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = typeof n === "number" && Number.isFinite(n) ? n : fallback;
  return Math.max(min, Math.min(max, num));
}

export function sanitizePreferences(raw: unknown): UserPreferences {
  const base = createDefaultPreferences();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Partial<UserPreferences>;
  const a = (obj.appearance && typeof obj.appearance === "object" ? obj.appearance : {}) as Partial<AppearancePrefs>;
  const n = (obj.narration && typeof obj.narration === "object" ? obj.narration : {}) as Partial<VoiceNarrationPrefs>;
  const ann = (n.announcements && typeof n.announcements === "object" ? n.announcements : {}) as Partial<NarrationAnnouncements>;

  return {
    version: 1,
    aiMode: obj.aiMode === "hybrid" ? "hybrid" : "offline",
    appearance: {
      uiTheme: VALID_UI_THEMES.has(a.uiTheme as UiTheme) ? (a.uiTheme as UiTheme) : base.appearance.uiTheme,
      ambientBackground: a.ambientBackground !== false,
      boardTheme: VALID_BOARD_THEMES.has(a.boardTheme as BoardThemeId) ? (a.boardTheme as BoardThemeId) : base.appearance.boardTheme,
      pieceStyle: VALID_PIECE_STYLES.has(a.pieceStyle as PieceStyleId) ? (a.pieceStyle as PieceStyleId) : base.appearance.pieceStyle,
      boardSize: VALID_BOARD_SIZES.has(a.boardSize as BoardSize) ? (a.boardSize as BoardSize) : base.appearance.boardSize,
      showCoordinates: a.showCoordinates !== false,
      legalHighlights: a.legalHighlights !== false,
      lastMoveHighlight: a.lastMoveHighlight !== false,
      animations: a.animations !== false,
      soundEffects: a.soundEffects !== false,
      boardViewMode: VALID_VIEW_MODES.has(a.boardViewMode as BoardViewMode) ? (a.boardViewMode as BoardViewMode) : base.appearance.boardViewMode,
      cameraPreset: VALID_CAMERA_PRESETS.has(a.cameraPreset as CameraPresetPref) ? (a.cameraPreset as CameraPresetPref) : base.appearance.cameraPreset,
      graphicsQuality: VALID_QUALITY.has(a.graphicsQuality as GraphicsQualityPref) ? (a.graphicsQuality as GraphicsQualityPref) : base.appearance.graphicsQuality,
    },
    narration: {
      enabled: n.enabled !== false,
      voiceURI: typeof n.voiceURI === "string" ? n.voiceURI.slice(0, 200) : "",
      accent: VALID_ACCENTS.has(n.accent as NarrationAccent) ? (n.accent as NarrationAccent) : base.narration.accent,
      rate: clamp(n.rate, 0.7, 1.4, base.narration.rate),
      pitch: clamp(n.pitch, 0.8, 1.2, base.narration.pitch),
      volume: clamp(n.volume, 0.0, 1.0, base.narration.volume),
      verbosity: VALID_VERBOSITY.has(n.verbosity as NarrationVerbosity) ? (n.verbosity as NarrationVerbosity) : base.narration.verbosity,
      announcements: {
        moves: ann.moves !== false,
        captures: ann.captures !== false,
        checks: ann.checks !== false,
        gameResults: ann.gameResults !== false,
        hints: ann.hints !== false,
        navigation: ann.navigation !== false,
      },
    },
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : base.updatedAt,
  };
}

function getSafeStorage(): Storage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadPreferences(userId?: string, storage: Storage | null = getSafeStorage()): UserPreferences {
  if (!storage) return createDefaultPreferences();
  try {
    const key = userId && userId !== "guest" ? `${PREFERENCES_STORAGE_KEY}.${userId}` : PREFERENCES_STORAGE_KEY;
    const raw = storage.getItem(key) || storage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) return createDefaultPreferences();
    return sanitizePreferences(JSON.parse(raw));
  } catch {
    return createDefaultPreferences();
  }
}

export function savePreferences(
  prefs: UserPreferences,
  userId?: string,
  storage: Storage | null = getSafeStorage()
): UserPreferences {
  const next: UserPreferences = { ...sanitizePreferences(prefs), updatedAt: new Date().toISOString() };
  if (!storage) return next;
  try {
    const serialized = JSON.stringify(next);
    storage.setItem(PREFERENCES_STORAGE_KEY, serialized);
    if (userId && userId !== "guest") {
      storage.setItem(`${PREFERENCES_STORAGE_KEY}.${userId}`, serialized);
    }
  } catch {
    // Ignore storage quota errors.
  }
  return next;
}

export function resolveEffectiveUiTheme(uiTheme: UiTheme): "dark" | "light" {
  if (uiTheme === "light" || uiTheme === "dark") return uiTheme;
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}

