export const GAME_MODES = {
  "visually-impaired": {
    title: "Visually Impaired",
    description: "Designed for players who rely on spoken information rather than the visual chessboard.",
    symbol: "♔",
  },
  "physically-disabled": {
    title: "Physically Disabled",
    description: "Designed for players who prefer hands-free interaction and voice-led controls.",
    symbol: "♘",
  },
  beginner: {
    title: "Beginner",
    description: "For players learning chess rules, building confidence and practicing at their own pace.",
    symbol: "♙",
  },
  normal: {
    title: "Normal",
    description: "The classic chess experience with the existing mouse and voice controls.",
    symbol: "♜",
  },
} as const;

export type GameMode = keyof typeof GAME_MODES;

export const MODE_ORDER: readonly GameMode[] = [
  "visually-impaired",
  "physically-disabled",
  "beginner",
  "normal",
];

export function isGameMode(value: string | undefined): value is GameMode {
  return typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(GAME_MODES, value);
}
