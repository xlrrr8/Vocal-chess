import type { GameMode } from "./gameModes";

export type Control = "computer" | "friend" | "pause" | "resume" | "restart" |
  "undo" | "modes" | "home" | "fullscreen" | "exit-fullscreen" |
  "analyze" | "back-board" | "help" | "animations-on" | "animations-off" |
  "play-white" | "play-black";
export type MenuCommand = { kind: "modes" | "home" | "help" } | { kind: "select"; mode: GameMode };

export function commandText(raw: string): string {
  return raw.toLowerCase().replace(/[,.!?;:]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^please\s+/, "").replace(/\s+please$/, "");
}
const controls: Record<string, Control> = {
  "play computer": "computer", "play against computer": "computer",
  "play the computer": "computer", "computer opponent": "computer",
  "play with a friend": "friend", "play with friend": "friend",
  "two player": "friend", "two players": "friend",
  "pause": "pause", "pause game": "pause", "pause the game": "pause",
  "resume": "resume", "resume game": "resume", "resume the game": "resume", "continue game": "resume",
  "new game": "restart", "restart game": "restart", "start new game": "restart",
  "undo": "undo", "undo move": "undo", "undo last move": "undo", "take back": "undo",
  "mode selection": "modes", "change mode": "modes", "choose mode": "modes", "back to modes": "modes",
  "home": "home", "go home": "home", "back to home": "home", "home page": "home",
  "fullscreen": "fullscreen", "full screen": "fullscreen", "enter fullscreen": "fullscreen", "enter full screen": "fullscreen",
  "exit fullscreen": "exit-fullscreen", "exit full screen": "exit-fullscreen",
  "analyze game": "analyze", "analyse game": "analyze", "analyze the game": "analyze",
  "back to board": "back-board", "close results": "back-board",
  "help": "help", "voice help": "help", "available commands": "help",
  "animations on": "animations-on", "enable animations": "animations-on",
  "animations off": "animations-off", "disable animations": "animations-off",
  "play as white": "play-white", "switch to white": "play-white",
  "play as black": "play-black", "switch to black": "play-black",
};
const modeNames: Record<string, GameMode> = {
  "visually impaired": "visually-impaired", "visual": "visually-impaired", "option one": "visually-impaired", "option 1": "visually-impaired",
  "physically disabled": "physically-disabled", "physical": "physically-disabled", "option two": "physically-disabled", "option 2": "physically-disabled",
  "beginner": "beginner", "option three": "beginner", "option 3": "beginner",
  "normal": "normal", "option four": "normal", "option 4": "normal",
};

export function parseControl(raw: string): Control | null {
  const key = commandText(raw);
  return Object.prototype.hasOwnProperty.call(controls, key) ? controls[key] : null;
}

export function parseMenuCommand(raw: string): MenuCommand | null {
  const text = commandText(raw);
  if (/^(start playing|start chess|play chess|choose (a |your )?mode|change mode|back to modes|mode selection)$/.test(text)) return { kind: "modes" };
  if (/^(home|go home|back to home|home page)$/.test(text)) return { kind: "home" };
  if (/^(help|voice help|available commands)$/.test(text)) return { kind: "help" };
  const name = text.replace(/^(?:select|choose|open)\s+/, "").replace(/\s+mode$/, "");
  if (Object.prototype.hasOwnProperty.call(modeNames, name)) return { kind: "select", mode: modeNames[name] };
  return null;
}

export function confirmation(raw: string): "yes" | "no" | null {
  const text = commandText(raw);
  if (/^(yes(?: yes)*|confirm|correct|yes please)$/.test(text)) return "yes";
  if (/^(no|cancel|cancel command|never mind)$/.test(text)) return "no";
  return null;
}
export const CONTROL_HELP = "Say play computer or play with a friend. Say pause game or resume game. Say undo last move, restart game, change mode, or go home. Say yes to confirm or cancel. Say analyze game after the game ends, or back to board. Say fullscreen, exit fullscreen, animations on or animations off. For chess moves, say knight to F three. For board assistance, say whose turn is it or what is on E four.";
export const MENU_HELP = "Say start playing, then choose visually impaired mode, physically disabled mode, beginner mode, or normal mode. Or say option one for visually impaired, option two for physically disabled, option three for beginner, or option four for normal. You can say go home.";
