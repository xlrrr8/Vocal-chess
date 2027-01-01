import { useCallback, useEffect, useState } from "react";
import type { Chess } from "chess.js";
import {
  clearSavedGame,
  downloadPgnFile,
  exportGameToPgn,
  loadSavedGame,
  saveGame,
  validateAndParsePgn,
} from "../gamePersistence";
import type {
  PgnParseResult,
  SavedGameRecord,
  SavedGameSettings,
} from "../gamePersistence";
import type { GameMode } from "../gameModes";

export function useGamePersistence(
  mode: GameMode,
  game: Chess,
  fen: string,
  settings: SavedGameSettings,
  readyToAutosave: boolean,
  storage?: Storage | null
) {
  const [savedRecord, setSavedRecord] = useState<SavedGameRecord | null>(() => {
    const loaded = loadSavedGame(storage);
    if (loaded && loaded.moveCount > 0) return loaded;
    return null;
  });

  // Auto-save whenever position or relevant settings change (only once active game has moves).
  useEffect(() => {
    if (!readyToAutosave) return;
    if (game.history().length === 0) return;
    if (game.isGameOver()) {
      clearSavedGame(storage);
      setSavedRecord(null);
      return;
    }
    const ok = saveGame(game, mode, settings, storage);
    if (ok) {
      setSavedRecord(null);
    }
  }, [readyToAutosave, game, fen, mode, settings, storage]);

  const dismissSavedRecord = useCallback(() => {
    setSavedRecord(null);
  }, []);

  const discardSavedGame = useCallback(() => {
    clearSavedGame(storage);
    setSavedRecord(null);
  }, [storage]);

  const exportPgnText = useCallback(
    () =>
      exportGameToPgn(game, {
        mode,
        isAiMode: settings.isAiMode,
        playerColor: settings.playerColor,
      }),
    [game, mode, settings.isAiMode, settings.playerColor]
  );

  const downloadPgn = useCallback(() => {
    const pgn = exportPgnText();
    downloadPgnFile(pgn, `vocal-chess-${mode}.pgn`);
    return pgn;
  }, [exportPgnText, mode]);

  const parseImport = useCallback((rawText: string): PgnParseResult => {
    return validateAndParsePgn(rawText);
  }, []);

  return {
    savedRecord,
    dismissSavedRecord,
    discardSavedGame,
    exportPgnText,
    downloadPgn,
    parseImport,
  };
}
