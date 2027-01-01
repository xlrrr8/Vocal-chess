// Speech synthesis and shared voice types separated from VoiceController.tsx
// so React Fast Refresh only sees component exports in .tsx files.
// Delegates spoken output to the centralized reusable narrationService.

import {
  MAX_TTS_GUARD_MS,
  announce,
  getActiveNarrationId,
  repeatLastAnnouncement,
  stopSpeaking,
} from "./voice/narrationService";
import type { NarrationEventDetail, NarrationCategory, NarrationPriority } from "./voice/narrationService";

export type VoiceStatus =
  | "idle"
  | "listening"
  | "processing"
  | "error";

export type VoiceProvider =
  | "none"
  | "vosk"
  | "browser"
  | "groq";

export const PROVIDER_LABELS: Record<VoiceProvider, string> = {
  none: "",
  vosk: "Offline Vosk",
  browser: "Browser Speech",
  groq: "Groq Whisper",
};

export interface SpeechAlternative {
  transcript: string;
  confidence: number;
}

export type { NarrationEventDetail, NarrationCategory, NarrationPriority };
export { MAX_TTS_GUARD_MS, getActiveNarrationId, repeatLastAnnouncement, stopSpeaking };

export function speak(
  text: string,
  options?: { category?: NarrationCategory; priority?: NarrationPriority; allowRepeat?: boolean }
): void {
  announce(text, options);
}
