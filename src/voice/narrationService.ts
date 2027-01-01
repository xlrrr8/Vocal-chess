// Centralized browser and opt-in neural narration service.
// Domain-agnostic: reusable verbatim in the AI Learning & Career Ecosystem.
// Features:
//   - Ranks natural/enhanced English voices with graceful accent fallback (en-IN, en-US, en-GB)
//   - Priority interruption (critical > normal > low) & stale-speech cancellation
//   - Short-window duplicate suppression
//   - Repeat-last-announcement & stop-speaking controls
//   - Preserves `vocal-chess-narration` echo-guard events for VoiceController

import type { VoiceNarrationPrefs, NarrationAccent } from "../platform/preferences/preferencesStore";
import { createDefaultPreferences } from "../platform/preferences/preferencesStore";
import { sanitizeForSpeech } from "./ttsFormat";
import { cancelKokoro, getKokoroOptIn, getKokoroRuntimeStatus, speakWithKokoro } from "./kokoroAdapter";

export type NarrationPriority = "low" | "normal" | "critical";
export type NarrationCategory =
  | "move"
  | "capture"
  | "check"
  | "gameResult"
  | "hint"
  | "navigation"
  | "preview"
  | "general";

export interface NarrationEventDetail {
  phase: "start" | "end";
  id?: number;
  maxDurationMs?: number;
}

export interface VoiceOptionInfo {
  voiceURI: string;
  name: string;
  lang: string;
  naturalHint: boolean;
}

export const MAX_TTS_GUARD_MS = 20000;
const DEDUP_WINDOW_MS = 1600;

let activeNarrationId = 0;
let activePriority: NarrationPriority = "low";
let isCurrentlySpeaking = false;
let lastSpokenText = "";
let lastSpokenAt = 0;
let guardTimer: number | undefined;
export type NarrationPlaybackStatus = "idle" | "generating" | "neural" | "browser" | "fallback" | "unavailable";
let playbackStatus: NarrationPlaybackStatus = "idle";
export function getNarrationPlaybackStatus(): NarrationPlaybackStatus { return playbackStatus; }
function setPlaybackStatus(status: NarrationPlaybackStatus) {
  playbackStatus = status;
  window.dispatchEvent(new Event("vocal-chess-narration-status"));
}
function clearGuard() {
  if (guardTimer !== undefined) window.clearTimeout(guardTimer);
  guardTimer = undefined;
}
function emitNarration(phase: "start" | "end", id: number, maxDurationMs?: number) {
  window.dispatchEvent(new CustomEvent<NarrationEventDetail>("vocal-chess-narration", {
    detail: { phase, id, maxDurationMs },
  }));
}
let currentPrefs: VoiceNarrationPrefs = createDefaultPreferences().narration;

const NATURAL_VOICE_KEYWORDS = [
  "natural",
  "neural",
  "online",
  "enhanced",
  "google",
  "neerja",
  "prabhat",
  "aria",
  "jenny",
  "guy",
  "sonia",
  "libby",
  "samantha",
  "daniel",
  "rishi",
  "moira",
  "serena",
];

export function getActiveNarrationId(): number {
  return activeNarrationId;
}

export function getLastAnnouncement(): string {
  return lastSpokenText;
}

export function updateNarrationPreferences(prefs: VoiceNarrationPrefs): void {
  currentPrefs = prefs;
}

export function getNarrationPreferences(): VoiceNarrationPrefs {
  return currentPrefs;
}

function isNaturalHint(name: string): boolean {
  const lower = name.toLowerCase();
  return NATURAL_VOICE_KEYWORDS.some((kw) => lower.includes(kw));
}

export function listEnglishVoices(): VoiceOptionInfo[] {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
  const voices = window.speechSynthesis.getVoices() || [];
  return voices
    .filter((v) => /^en([-_]|$)/i.test(v.lang))
    .map((v) => ({
      voiceURI: v.voiceURI,
      name: v.name,
      lang: v.lang,
      naturalHint: isNaturalHint(v.name),
    }))
    .sort((a, b) => Number(b.naturalHint) - Number(a.naturalHint) || a.name.localeCompare(b.name));
}

export function selectPreferredVoice(
  voices: SpeechSynthesisVoice[],
  prefs: Pick<VoiceNarrationPrefs, "voiceURI" | "accent">
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  if (prefs.voiceURI) {
    const exact = voices.find((v) => v.voiceURI === prefs.voiceURI);
    if (exact) return exact;
  }

  const english = voices.filter((v) => /^en([-_]|$)/i.test(v.lang));
  if (!english.length) return voices[0];

  const targetLang: NarrationAccent = prefs.accent;
  const scoreVoice = (v: SpeechSynthesisVoice): number => {
    let score = 0;
    const langNorm = v.lang.toLowerCase().replace("_", "-");
    if (targetLang !== "auto" && langNorm === targetLang.toLowerCase()) score += 40;
    else if (targetLang !== "auto" && langNorm.startsWith(targetLang.toLowerCase().slice(0, 5))) score += 30;
    else if (langNorm.startsWith("en-in") || langNorm.startsWith("en-us") || langNorm.startsWith("en-gb")) score += 10;

    if (isNaturalHint(v.name)) score += 25;
    if (/natural|neural/i.test(v.name)) score += 15;
    if (v.localService) score += 3;
    return score;
  };

  return [...english].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0];
}

function isCategoryEnabled(category: NarrationCategory, prefs: VoiceNarrationPrefs): boolean {
  if (category === "preview" || category === "general") return true;
  if (!prefs.enabled) return false;
  if (category === "move") return prefs.announcements.moves;
  if (category === "capture") return prefs.announcements.captures;
  if (category === "check") return prefs.announcements.checks;
  if (category === "gameResult") return prefs.announcements.gameResults;
  if (category === "hint") return prefs.announcements.hints;
  if (category === "navigation") return prefs.announcements.navigation;
  return true;
}

export function stopSpeaking(): void {
  if (typeof window === "undefined") return;
  const wasActive = isCurrentlySpeaking;
  const id = ++activeNarrationId;
  clearGuard();
  isCurrentlySpeaking = false;
  activePriority = "low";
  cancelKokoro();
  try { window.speechSynthesis?.cancel(); } catch {}
  setPlaybackStatus("idle");
  if (wasActive) emitNarration("end", id);
}

export interface AnnounceOptions {
  category?: NarrationCategory;
  priority?: NarrationPriority;
  prefsOverride?: VoiceNarrationPrefs;
  skipSanitize?: boolean;
  allowRepeat?: boolean;
}

const PRIORITY_RANK: Record<NarrationPriority, number> = {
  low: 0,
  normal: 1,
  critical: 2,
};

export function announce(rawText: string, options: AnnounceOptions = {}): boolean {
  if (typeof window === "undefined") return false;

  const prefs = options.prefsOverride ?? currentPrefs;
  const category = options.category ?? "general";
  const priority = options.priority ?? (category === "check" || category === "gameResult" ? "critical" : "normal");

  if (!isCategoryEnabled(category, prefs)) return false;

  const text = options.skipSanitize ? rawText.trim() : sanitizeForSpeech(rawText);
  if (!text) return false;

  const now = Date.now();
  // Deduplicate identical consecutive announcements inside the short guard window.
  if (!options.allowRepeat && text === lastSpokenText && now - lastSpokenAt < DEDUP_WINDOW_MS) {
    return false;
  }

  // Never let a low-priority message interrupt an active critical announcement.
  if (isCurrentlySpeaking && PRIORITY_RANK[priority] < PRIORITY_RANK[activePriority]) {
    return false;
  }

  const neural = getKokoroOptIn();
  const neuralReady = neural.enabled && getKokoroRuntimeStatus().status === "ready" && text.length <= 320;
  const browserReady = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  if (!neuralReady && !browserReady) { setPlaybackStatus("unavailable"); return false; }

  stopSpeaking();
  const speechId = activeNarrationId;
  activePriority = priority;
  isCurrentlySpeaking = true;
  if (category !== "preview") {
    lastSpokenText = text;
    lastSpokenAt = now;
  }
  const current = () => speechId === activeNarrationId && isCurrentlySpeaking;
  const finish = () => {
    if (!current()) return;
    clearGuard();
    isCurrentlySpeaking = false;
    activePriority = "low";
    setPlaybackStatus("idle");
    emitNarration("end", speechId);
  };
  const startBrowser = (fallback: boolean) => {
    if (!current()) return;
    clearGuard();
    if (!browserReady) { finish(); setPlaybackStatus("unavailable"); return; }
    try {
      const utterance = new SpeechSynthesisUtterance(text);
      const chosen = selectPreferredVoice(window.speechSynthesis.getVoices() || [], prefs);
      if (chosen) { utterance.voice = chosen; utterance.lang = chosen.lang; }
      else utterance.lang = prefs.accent === "auto" ? "en-IN" : prefs.accent;
      utterance.rate = prefs.rate;
      utterance.pitch = prefs.pitch;
      utterance.volume = prefs.volume;
      utterance.onend = finish;
      utterance.onerror = () => { if (current()) { finish(); setPlaybackStatus("unavailable"); } };
      setPlaybackStatus(fallback ? "fallback" : "browser");
      emitNarration("start", speechId, MAX_TTS_GUARD_MS);
      guardTimer = window.setTimeout(() => {
        if (!current()) return;
        stopSpeaking();
      }, MAX_TTS_GUARD_MS);
      window.speechSynthesis.speak(utterance);
    } catch { finish(); setPlaybackStatus("unavailable"); }
  };

  if (!neuralReady) {
    startBrowser(neural.enabled);
    return true;
  }
  let switched = false;
  const fallback = () => {
    if (!current() || switched) return;
    switched = true;
    cancelKokoro();
    startBrowser(true);
  };
  setPlaybackStatus("generating");
  guardTimer = window.setTimeout(fallback, 10000);
  void speakWithKokoro(text, {
    voiceId: neural.voiceId, speed: prefs.rate, volume: prefs.volume,
    onPlaybackStart: () => {
      if (!current() || switched) return;
      clearGuard();
      setPlaybackStatus("neural");
      emitNarration("start", speechId, MAX_TTS_GUARD_MS);
      guardTimer = window.setTimeout(() => { if (current()) stopSpeaking(); }, MAX_TTS_GUARD_MS);
    },
  }).then(ok => {
    if (!current() || switched) return;
    if (ok) finish(); else fallback();
  }).catch(fallback);
  return true;
}

export function repeatLastAnnouncement(): boolean {
  if (!lastSpokenText) return false;
  return announce(lastSpokenText, {
    category: "general",
    priority: "normal",
    allowRepeat: true,
    skipSanitize: true,
  });
}

export function testVoiceSample(
  sampleText = "Your knight moves to F three. That develops a piece toward the center.",
  prefsOverride?: VoiceNarrationPrefs
): boolean {
  return announce(sampleText, {
    category: "preview",
    priority: "critical",
    allowRepeat: true,
    prefsOverride,
  });
}
