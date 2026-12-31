// Speech synthesis and shared voice types separated from VoiceController.tsx
// so React Fast Refresh only sees component exports in .tsx files.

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

export interface NarrationEventDetail {
  phase: "start" | "end";
  id?: number;
  maxDurationMs?: number;
}

export const MAX_TTS_GUARD_MS = 20000;

let activeNarrationId = 0;

export function getActiveNarrationId(): number {
  return activeNarrationId;
}

export function speak(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    return;
  }

  const maxDurationMs = Math.max(
    4000,
    Math.min(MAX_TTS_GUARD_MS, text.length * 110)
  );

  try {
    // Cancel stale in-flight speech to avoid backlog and echo overlap.
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore browser-specific cancel errors.
  }

  const speechId = ++activeNarrationId;

  window.dispatchEvent(
    new CustomEvent<NarrationEventDetail>("vocal-chess-narration", {
      detail: { phase: "start", id: speechId, maxDurationMs },
    })
  );

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-IN";
  utterance.rate = 1.0;
  utterance.pitch = 1.0;

  let ended = false;
  let guardTimer: number | undefined;

  const notifyEnd = () => {
    if (ended) return;
    ended = true;
    if (guardTimer !== undefined) window.clearTimeout(guardTimer);
    window.dispatchEvent(
      new CustomEvent<NarrationEventDetail>("vocal-chess-narration", {
        detail: { phase: "end", id: speechId },
      })
    );
  };

  utterance.onend = notifyEnd;
  utterance.onerror = notifyEnd;
  guardTimer = window.setTimeout(notifyEnd, maxDurationMs);

  window.speechSynthesis.speak(utterance);
}
