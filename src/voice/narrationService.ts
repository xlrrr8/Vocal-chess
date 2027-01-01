// Centralized, reusable Voice Narration Service (zero-cost Browser SpeechSynthesis).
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
import { cancelKokoro, getKokoroOptIn, isKokoroReady, speakWithKokoro } from "./kokoroAdapter";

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
  cancelKokoro();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser-specific cancel errors.
    }
  }
  isCurrentlySpeaking = false;
  activePriority = "low";
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<NarrationEventDetail>("vocal-chess-narration", {
        detail: { phase: "end", id: activeNarrationId },
      })
    );
  }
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
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return false;
  }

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

  const maxDurationMs = Math.max(
    4000,
    Math.min(MAX_TTS_GUARD_MS, text.length * 115)
  );

  try {
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore cancel errors.
  }

  const speechId = ++activeNarrationId;
  activePriority = priority;
  isCurrentlySpeaking = true;
  if (category !== "preview") {
    lastSpokenText = text;
    lastSpokenAt = now;
  }

  window.dispatchEvent(
    new CustomEvent<NarrationEventDetail>("vocal-chess-narration", {
      detail: { phase: "start", id: speechId, maxDurationMs },
    })
  );

  const speakWithBrowserFallback = (targetSpeechId: number) => {
    if (targetSpeechId !== activeNarrationId || typeof window === "undefined" || !("speechSynthesis" in window)) {
      notifyEnd();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices() || [];
    const chosen = selectPreferredVoice(voices, prefs);
    if (chosen) {
      utterance.voice = chosen;
      utterance.lang = chosen.lang;
    } else {
      utterance.lang = prefs.accent === "auto" ? "en-IN" : prefs.accent;
    }
    utterance.rate = prefs.rate;
    utterance.pitch = prefs.pitch;
    utterance.volume = prefs.volume;
    utterance.onend = notifyEnd;
    utterance.onerror = notifyEnd;
    window.speechSynthesis.speak(utterance);
  };

  let ended = false;
  let guardTimer: number | undefined;

  const notifyEnd = () => {
    if (ended) return;
    ended = true;
    if (speechId === activeNarrationId) {
      isCurrentlySpeaking = false;
      activePriority = "low";
    }
    if (guardTimer !== undefined) window.clearTimeout(guardTimer);
    window.dispatchEvent(
      new CustomEvent<NarrationEventDetail>("vocal-chess-narration", {
        detail: { phase: "end", id: speechId },
      })
    );
  };

  guardTimer = window.setTimeout(notifyEnd, maxDurationMs);

  // Route real move/capture/check/checkmate/coaching narration through Kokoro-82M when enabled & ready,
  // preserving full echo-guard start/end events and seamless Browser SpeechSynthesis fallback.
  const kokoroCfg = getKokoroOptIn();
  if (kokoroCfg.enabled && isKokoroReady()) {
    cancelKokoro();
    void speakWithKokoro(text, {
      voiceId: kokoroCfg.voiceId,
      speed: prefs.rate,
      volume: prefs.volume,
    }).then((played) => {
      if (speechId !== activeNarrationId || ended) return;
      if (played) {
        notifyEnd();
      } else {
        speakWithBrowserFallback(speechId);
      }
    });
    return true;
  }

  speakWithBrowserFallback(speechId);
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
