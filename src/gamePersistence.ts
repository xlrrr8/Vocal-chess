// Safe game persistence (localStorage) and validated PGN import/export.
// Pure helpers gracefully handle disabled storage, quota errors, and corrupt input.

import { Chess } from "chess.js";
import { isGameMode } from "./gameModes";
import type { GameMode } from "./gameModes";
import type { EngineDifficulty } from "./engine/types";

export const STORAGE_KEY = "vocal-chess.saved-game.v1";
export const STORAGE_VERSION = 1;
export const MAX_PGN_BYTES = 100 * 1024; // 100 KB generous cap for chess PGNs

const VALID_DIFFICULTIES = new Set<EngineDifficulty>([
  "easy",
  "medium",
  "hard",
  "expert",
]);

export interface SavedGameSettings {
  isAiMode: boolean;
  playerColor: "w" | "b";
  difficulty: EngineDifficulty;
  animations: boolean;
  announceMoves: boolean;
  hintsEnabled: boolean;
  legalHighlights: boolean;
}

export interface SavedGameRecord {
  version: number;
  mode: GameMode;
  fen: string;
  pgn: string;
  moveCount: number;
  settings: SavedGameSettings;
  updatedAt: string;
}

export interface PgnParseResult {
  ok: boolean;
  pgn?: string;
  fen?: string;
  moveCount?: number;
  error?: string;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage blocked by privacy settings.
  }
  return null;
}

export function isValidDifficulty(value: unknown): value is EngineDifficulty {
  return typeof value === "string" && VALID_DIFFICULTIES.has(value as EngineDifficulty);
}

export function validateSavedGame(raw: unknown): SavedGameRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== STORAGE_VERSION) return null;
  if (!isGameMode(typeof obj.mode === "string" ? obj.mode : undefined)) return null;
  if (typeof obj.pgn !== "string" || typeof obj.fen !== "string") return null;
  if (!obj.settings || typeof obj.settings !== "object") return null;

  const parsedPgn = validateAndParsePgn(obj.pgn);
  if (!parsedPgn.ok) return null;

  const s = obj.settings as Record<string, unknown>;
  const settings: SavedGameSettings = {
    isAiMode: Boolean(s.isAiMode),
    playerColor: s.playerColor === "b" ? "b" : "w",
    difficulty: isValidDifficulty(s.difficulty) ? s.difficulty : "easy",
    animations: s.animations !== false,
    announceMoves: s.announceMoves !== false,
    hintsEnabled: s.hintsEnabled !== false,
    legalHighlights: s.legalHighlights !== false,
  };

  return {
    version: STORAGE_VERSION,
    mode: obj.mode as GameMode,
    fen: parsedPgn.fen!,
    pgn: parsedPgn.pgn!,
    moveCount: parsedPgn.moveCount!,
    settings,
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
  };
}

export function saveGame(
  game: Chess,
  mode: GameMode,
  settings: SavedGameSettings,
  storage: Storage | null = getSafeStorage()
): boolean {
  if (!storage) return false;
  try {
    const pgn = game.pgn();
    const record: SavedGameRecord = {
      version: STORAGE_VERSION,
      mode,
      fen: game.fen(),
      pgn,
      moveCount: game.history().length,
      settings,
      updatedAt: new Date().toISOString(),
    };
    storage.setItem(STORAGE_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function loadSavedGame(
  storage: Storage | null = getSafeStorage()
): SavedGameRecord | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return validateSavedGame(parsed);
  } catch {
    return null;
  }
}

export function clearSavedGame(
  storage: Storage | null = getSafeStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function exportGameToPgn(
  game: Chess,
  meta: { mode: GameMode; isAiMode: boolean; playerColor: "w" | "b" }
): string {
  const clone = new Chess();
  const history = game.history({ verbose: true });
  for (const move of history) {
    clone.move({
      from: move.from,
      to: move.to,
      ...(move.promotion ? { promotion: move.promotion } : {}),
    });
  }

  const now = new Date();
  const dateStr = `${now.getUTCFullYear()}.${String(now.getUTCMonth() + 1).padStart(2, "0")}.${String(now.getUTCDate()).padStart(2, "0")}`;
  const result = clone.isCheckmate()
    ? clone.turn() === "w"
      ? "0-1"
      : "1-0"
    : clone.isDraw() || clone.isStalemate()
    ? "1/2-1/2"
    : "*";

  clone.setHeader("Event", "Vocal Chess 2.0 Game");
  clone.setHeader("Site", "Vocal Chess (Local)");
  clone.setHeader("Date", dateStr);
  clone.setHeader("Round", "1");
  clone.setHeader(
    "White",
    meta.isAiMode ? (meta.playerColor === "w" ? "Player" : "Vocal Chess Engine") : "White"
  );
  clone.setHeader(
    "Black",
    meta.isAiMode ? (meta.playerColor === "b" ? "Player" : "Vocal Chess Engine") : "Black"
  );
  clone.setHeader("Result", result);

  return clone.pgn({ maxWidth: 80 });
}

export function validateAndParsePgn(rawInput: string): PgnParseResult {
  if (typeof rawInput !== "string") {
    return { ok: false, error: "PGN input must be text." };
  }

  const cleaned = rawInput.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return { ok: false, error: "PGN input is empty." };
  }

  const byteLength =
    typeof TextEncoder !== "undefined"
      ? new TextEncoder().encode(cleaned).length
      : cleaned.length;
  if (byteLength > MAX_PGN_BYTES) {
    return {
      ok: false,
      error: `PGN exceeds maximum allowed size (${Math.round(MAX_PGN_BYTES / 1024)} KB).`,
    };
  }

  try {
    const temp = new Chess();
    temp.loadPgn(cleaned, { strict: false });
    const moves = temp.history();
    return {
      ok: true,
      pgn: temp.pgn(),
      fen: temp.fen(),
      moveCount: moves.length,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid PGN syntax.";
    return {
      ok: false,
      error: `Could not load PGN: ${message}`,
    };
  }
}

export function downloadPgnFile(pgn: string, filename = "vocal-chess-game.pgn"): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "_") || "vocal-chess-game.pgn";
  const blob = new Blob([pgn], { type: "application/x-chess-pgn;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
