import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  createDefaultPreferences,
  loadPreferences,
  resolveEffectiveUiTheme,
  savePreferences,
} from "./preferencesStore";
import type {
  AiModePref,
  AppearancePrefs,
  UserPreferences,
  VoiceNarrationPrefs,
} from "./preferencesStore";
import { updateNarrationPreferences } from "../../voice/narrationService";
import { getBoardTheme } from "../../chess/boardThemes";

interface PreferencesContextValue {
  prefs: UserPreferences;
  effectiveTheme: "dark" | "light";
  updateAiMode: (mode: AiModePref) => void;
  updateAppearance: (patch: Partial<AppearancePrefs>) => void;
  updateNarration: (patch: Partial<VoiceNarrationPrefs>) => void;
  resetPreferences: () => void;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export const PreferencesProvider: React.FC<{ userId?: string; children: React.ReactNode }> = ({
  userId,
  children,
}) => {
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadPreferences(userId));
  const [systemTick, setSystemTick] = useState(0);

  // Reload user-scoped preferences when switching accounts.
  useEffect(() => {
    setPrefs(loadPreferences(userId));
  }, [userId]);

  // Listen to OS theme preference changes when uiTheme === "system".
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(prefers-color-scheme: light)");
    const listener = () => setSystemTick((t) => t + 1);
    mql.addEventListener?.("change", listener);
    return () => mql.removeEventListener?.("change", listener);
  }, []);

  const effectiveTheme = useMemo(
    () => resolveEffectiveUiTheme(prefs.appearance.uiTheme),
    [prefs.appearance.uiTheme, systemTick]
  );

  // Apply theme CSS vars & voice narration prefs live to the entire document.
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", effectiveTheme);
    root.setAttribute("data-ambient-background", prefs.appearance.ambientBackground !== false ? "on" : "off");
    root.setAttribute("data-board-theme", prefs.appearance.boardTheme);
    root.setAttribute("data-piece-style", prefs.appearance.pieceStyle);
    root.setAttribute("data-board-size", prefs.appearance.boardSize);

    const theme = getBoardTheme(prefs.appearance.boardTheme);
    root.style.setProperty("--board-light", theme.light);
    root.style.setProperty("--board-dark", theme.dark);
    root.style.setProperty("--board-coord-light", theme.coordLight);
    root.style.setProperty("--board-coord-dark", theme.coordDark);
    root.style.setProperty("--board-last-light", theme.lastMoveLight);
    root.style.setProperty("--board-last-dark", theme.lastMoveDark);
    root.style.setProperty("--board-selected", theme.selected);
    root.style.setProperty("--board-check", theme.check);
    root.style.setProperty("--board-hint-from", theme.hintFrom);
    root.style.setProperty("--board-hint-to", theme.hintTo);

    updateNarrationPreferences(prefs.narration);
  }, [effectiveTheme, prefs]);

  const updateAiMode = useCallback(
    (aiMode: AiModePref) => {
      setPrefs((prev) => savePreferences({ ...prev, aiMode }, userId));
    },
    [userId]
  );

  const updateAppearance = useCallback(
    (patch: Partial<AppearancePrefs>) => {
      setPrefs((prev) =>
        savePreferences({ ...prev, appearance: { ...prev.appearance, ...patch } }, userId)
      );
    },
    [userId]
  );

  const updateNarration = useCallback(
    (patch: Partial<VoiceNarrationPrefs>) => {
      setPrefs((prev) =>
        savePreferences(
          {
            ...prev,
            narration: {
              ...prev.narration,
              ...patch,
              announcements: patch.announcements
                ? { ...prev.narration.announcements, ...patch.announcements }
                : prev.narration.announcements,
            },
          },
          userId
        )
      );
    },
    [userId]
  );

  const resetPreferences = useCallback(() => {
    const fresh = createDefaultPreferences();
    setPrefs(savePreferences(fresh, userId));
  }, [userId]);

  const value = useMemo(
    () => ({ prefs, effectiveTheme, updateAiMode, updateAppearance, updateNarration, resetPreferences }),
    [prefs, effectiveTheme, updateAiMode, updateAppearance, updateNarration, resetPreferences]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
};

export function usePreferences(): PreferencesContextValue {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences must be used inside <PreferencesProvider>");
  return ctx;
}

