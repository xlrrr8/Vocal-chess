// Seven original, accessible Chessboard Themes (CSS variables, zero external assets).

import type { BoardThemeId } from "../platform/preferences/preferencesStore";

export interface BoardThemeDefinition {
  id: BoardThemeId;
  name: string;
  description: string;
  light: string;
  dark: string;
  coordLight: string;
  coordDark: string;
  lastMoveLight: string;
  lastMoveDark: string;
  selected: string;
  check: string;
  hintFrom: string;
  hintTo: string;
}

export const BOARD_THEMES: BoardThemeDefinition[] = [
  {
    id: "classic-green",
    name: "Classic Green",
    description: "Balanced tournament green and cream",
    light: "#ebecd0",
    dark: "#739552",
    coordLight: "#739552",
    coordDark: "#ebecd0",
    lastMoveLight: "#f6f669",
    lastMoveDark: "#baca2b",
    selected: "rgba(246, 246, 105, 0.72)",
    check: "rgba(220, 38, 38, 0.75)",
    hintFrom: "rgba(56, 189, 248, 0.52)",
    hintTo: "rgba(34, 197, 94, 0.56)",
  },
  {
    id: "royal-wood",
    name: "Royal Wood",
    description: "Warm walnut and maple timber",
    light: "#f0d9b5",
    dark: "#b58863",
    coordLight: "#9c6f4a",
    coordDark: "#f0d9b5",
    lastMoveLight: "#f7ec8b",
    lastMoveDark: "#d4b44a",
    selected: "rgba(245, 225, 110, 0.7)",
    check: "rgba(200, 35, 35, 0.78)",
    hintFrom: "rgba(56, 189, 248, 0.48)",
    hintTo: "rgba(22, 163, 74, 0.54)",
  },
  {
    id: "ocean-blue",
    name: "Ocean Blue",
    description: "Calm slate blue and frost white",
    light: "#e3edf5",
    dark: "#4d7aa3",
    coordLight: "#3b658d",
    coordDark: "#e3edf5",
    lastMoveLight: "#fde68a",
    lastMoveDark: "#7ab3d4",
    selected: "rgba(253, 224, 71, 0.65)",
    check: "rgba(220, 38, 38, 0.76)",
    hintFrom: "rgba(14, 165, 233, 0.5)",
    hintTo: "rgba(16, 185, 129, 0.55)",
  },
  {
    id: "midnight",
    name: "Midnight",
    description: "Low-glare charcoal and cool steel",
    light: "#cbd5e1",
    dark: "#3b475c",
    coordLight: "#334155",
    coordDark: "#e2e8f0",
    lastMoveLight: "#93c5fd",
    lastMoveDark: "#4f6b99",
    selected: "rgba(129, 140, 248, 0.6)",
    check: "rgba(239, 68, 68, 0.78)",
    hintFrom: "rgba(56, 189, 248, 0.55)",
    hintTo: "rgba(74, 222, 128, 0.55)",
  },
  {
    id: "marble",
    name: "Marble",
    description: "Refined stone gray and ivory",
    light: "#f2f0ec",
    dark: "#7c838d",
    coordLight: "#5f6670",
    coordDark: "#f2f0ec",
    lastMoveLight: "#e5e0a8",
    lastMoveDark: "#9aa07c",
    selected: "rgba(234, 179, 8, 0.52)",
    check: "rgba(220, 38, 38, 0.75)",
    hintFrom: "rgba(14, 165, 233, 0.5)",
    hintTo: "rgba(34, 197, 94, 0.5)",
  },
  {
    id: "royal-purple",
    name: "Royal Purple",
    description: "Soft lavender and muted plum",
    light: "#ece6f5",
    dark: "#6d5b97",
    coordLight: "#574680",
    coordDark: "#ece6f5",
    lastMoveLight: "#fde68a",
    lastMoveDark: "#a690c7",
    selected: "rgba(250, 204, 21, 0.58)",
    check: "rgba(225, 29, 72, 0.76)",
    hintFrom: "rgba(56, 189, 248, 0.5)",
    hintTo: "rgba(52, 211, 153, 0.52)",
  },
  {
    id: "high-contrast",
    name: "High Contrast",
    description: "Maximum accessibility luminance separation",
    light: "#ffffff",
    dark: "#111827",
    coordLight: "#111827",
    coordDark: "#ffffff",
    lastMoveLight: "#fef08a",
    lastMoveDark: "#eab308",
    selected: "rgba(59, 130, 246, 0.65)",
    check: "rgba(220, 38, 38, 0.9)",
    hintFrom: "rgba(2, 132, 199, 0.72)",
    hintTo: "rgba(22, 163, 74, 0.78)",
  },
];

export function getBoardTheme(id: BoardThemeId): BoardThemeDefinition {
  return BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0];
}
